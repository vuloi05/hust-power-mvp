package vn.edu.hust.powerlink.lending;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Component
public class StudentLendingEventBroker {

    public static final int MAX_EMITTERS_PER_USER = 3;
    public static final long EMITTER_TIMEOUT_MS = 300_000L;
    public static final long HEARTBEAT_INTERVAL_MS = 20_000L;

    private static final Logger log = LoggerFactory.getLogger(StudentLendingEventBroker.class);
    private static final String EVENT_NAME_LENDING_UPDATED = "lending-updated";
    private static final String EVENT_NAME_SUPERSEDED = "superseded";

    private final ConcurrentHashMap<String, Deque<EmitterEntry>> emittersByStudent =
            new ConcurrentHashMap<>();
    private final AtomicLong emitterIdSeq = new AtomicLong(0L);
    private final AtomicLong eventIdSeq = new AtomicLong(0L);
    private final Clock clock;

    public StudentLendingEventBroker() {
        this(Clock.systemUTC());
    }

    @Autowired
    public StudentLendingEventBroker(Clock clock) {
        this.clock = clock == null ? Clock.systemUTC() : clock;
    }

    public SseEmitter subscribe(String studentCode) {
        String key = normalizeStudentCode(studentCode);
        if (key.isEmpty()) {
            throw new IllegalArgumentException("studentCode must not be blank");
        }

        SseEmitter emitter = new SseEmitter(EMITTER_TIMEOUT_MS);
        EmitterEntry entry = new EmitterEntry(emitterIdSeq.incrementAndGet(), emitter);

        List<SseEmitter> evicted = new ArrayList<>();
        emittersByStudent.compute(key, (_, existing) -> {
            Deque<EmitterEntry> deque = existing == null
                    ? new ArrayDeque<>(MAX_EMITTERS_PER_USER)
                    : existing;
            while (deque.size() >= MAX_EMITTERS_PER_USER) {
                EmitterEntry oldest = deque.pollFirst();
                if (oldest != null) {
                    evicted.add(oldest.emitter());
                }
            }
            deque.addLast(entry);
            return deque;
        });

        for (SseEmitter oldEmitter : evicted) {
            sendSupersededAndComplete(oldEmitter, key);
        }

        emitter.onCompletion(() -> removeEmitter(key, entry));
        emitter.onTimeout(() -> {
            removeEmitter(key, entry);
            safeComplete(emitter);
        });
        emitter.onError(_ -> removeEmitter(key, entry));

        try {
            emitter.send(SseEmitter.event().comment("connected"));
        } catch (IOException | IllegalStateException ex) {
            removeEmitter(key, entry);
            safeComplete(emitter);
        }

        return emitter;
    }

    public void publish(LendingStateChangedEvent event) {
        if (event == null || event.studentCode() == null) {
            return;
        }
        String key = normalizeStudentCode(event.studentCode());
        if (key.isEmpty()) {
            return;
        }

        List<EmitterEntry> snapshot = new ArrayList<>();
        emittersByStudent.computeIfPresent(key, (_, deque) -> {
            snapshot.addAll(deque);
            return deque;
        });
        if (snapshot.isEmpty()) {
            return;
        }

        StudentLendingEventPayload payload = StudentLendingEventPayload.fromEvent(event);
        String eventId = Long.toString(eventIdSeq.incrementAndGet());

        for (EmitterEntry entry : snapshot) {
            try {
                entry.emitter().send(
                        SseEmitter.event()
                                .id(eventId)
                                .name(EVENT_NAME_LENDING_UPDATED)
                                .data(payload, MediaType.APPLICATION_JSON)
                );
            } catch (IOException | IllegalStateException ex) {
                removeEmitter(key, entry);
                safeComplete(entry.emitter());
            }
        }
    }

    @Scheduled(fixedDelay = HEARTBEAT_INTERVAL_MS)
    public void sendHeartbeat() {
        List<Map.Entry<String, EmitterEntry>> snapshot = new ArrayList<>();
        for (String key : emittersByStudent.keySet()) {
            emittersByStudent.computeIfPresent(key, (ignoredKey, deque) -> {
                for (EmitterEntry entry : deque) {
                    snapshot.add(Map.entry(ignoredKey, entry));
                }
                return deque;
            });
        }
        for (Map.Entry<String, EmitterEntry> item : snapshot) {
            EmitterEntry entry = item.getValue();
            try {
                entry.emitter().send(SseEmitter.event().comment("heartbeat"));
            } catch (IOException | IllegalStateException ex) {
                removeEmitter(item.getKey(), entry);
                safeComplete(entry.emitter());
            }
        }
    }

    public void disconnectStudent(String studentCode) {
        String key = normalizeStudentCode(studentCode);
        if (key.isEmpty()) {
            return;
        }
        Deque<EmitterEntry> removed = emittersByStudent.remove(key);
        if (removed == null || removed.isEmpty()) {
            return;
        }
        for (EmitterEntry entry : removed) {
            safeComplete(entry.emitter());
        }
    }

    @PreDestroy
    public void shutdown() {
        List<EmitterEntry> all = new ArrayList<>();
        for (String key : emittersByStudent.keySet()) {
            Deque<EmitterEntry> removed = emittersByStudent.remove(key);
            if (removed != null) {
                all.addAll(removed);
            }
        }
        for (EmitterEntry entry : all) {
            safeComplete(entry.emitter());
        }
    }

    public int activeConnectionCount(String studentCode) {
        String key = normalizeStudentCode(studentCode);
        if (key.isEmpty()) {
            return 0;
        }
        int[] count = {0};
        emittersByStudent.computeIfPresent(key, (_, deque) -> {
            count[0] = deque.size();
            return deque;
        });
        return count[0];
    }

    private void removeEmitter(String key, EmitterEntry entry) {
        emittersByStudent.computeIfPresent(key, (_, deque) -> {
            deque.removeIf(item -> item.id() == entry.id());
            return deque.isEmpty() ? null : deque;
        });
    }

    private static String normalizeStudentCode(String studentCode) {
        return studentCode == null ? "" : studentCode.trim();
    }

    private void sendSupersededAndComplete(SseEmitter oldEmitter, String studentCode) {
        StudentLendingEventPayload payload = new StudentLendingEventPayload(
                LendingEventType.SUPERSEDED,
                studentCode,
                null,
                null,
                null,
                null,
                Instant.now(clock)
        );
        String eventId = Long.toString(eventIdSeq.incrementAndGet());
        try {
            oldEmitter.send(
                    SseEmitter.event()
                            .id(eventId)
                            .name(EVENT_NAME_SUPERSEDED)
                            .data(payload, MediaType.APPLICATION_JSON)
            );
        } catch (IOException | IllegalStateException ex) {
            log.debug("Failed to deliver superseded event before emitter completion: {}", ex.getMessage());
        }
        safeComplete(oldEmitter);
    }

    private static void safeComplete(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (IllegalStateException ex) {
            log.debug("SSE emitter already completed: {}", ex.getMessage());
        }
    }

    private record EmitterEntry(long id, SseEmitter emitter) {
    }
}
