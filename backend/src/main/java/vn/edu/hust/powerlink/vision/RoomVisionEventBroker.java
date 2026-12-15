package vn.edu.hust.powerlink.vision;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.edu.hust.powerlink.common.exception.RateLimitExceededException;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;

@Component
public class RoomVisionEventBroker {

    public static final long EMITTER_TIMEOUT_MS = 300_000L;
    public static final long HEARTBEAT_INTERVAL_MS = 20_000L;
    public static final String EVENT_VISION_DESK_UPDATE = "vision-desk-update";
    public static final String EVENT_CAMERA_STATUS_UPDATE = "camera-status-update";
    public static final String EVENT_SUPERSEDED = "superseded";

    private static final Logger log = LoggerFactory.getLogger(RoomVisionEventBroker.class);

    private final ReentrantLock registryLock = new ReentrantLock();
    private final Map<String, Map<String, Deque<EmitterEntry>>> emittersByRoomAndUser = new ConcurrentHashMap<>();
    private final AtomicLong emitterIdSeq = new AtomicLong(0L);
    private final AtomicLong eventIdSeq = new AtomicLong(0L);
    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;
    private int totalActiveEmitters;

    public RoomVisionEventBroker() {
        this(new PowerlinkVisionProperties(), Clock.systemUTC());
    }

    @Autowired
    public RoomVisionEventBroker(PowerlinkVisionProperties visionProperties, Clock clock) {
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public SseEmitter subscribe(String roomCode, String userKey) {
        String normalizedRoom = normalizeRoomKey(roomCode);
        String normalizedUser = normalizeUserKey(userKey);
        if (normalizedRoom.isEmpty() || normalizedUser.isEmpty()) {
            throw new IllegalArgumentException("roomCode and userKey must not be blank");
        }

        SseEmitter emitter = new SseEmitter(EMITTER_TIMEOUT_MS);
        EmitterEntry entry = new EmitterEntry(emitterIdSeq.incrementAndGet(), emitter);
        List<SseEmitter> evicted = new ArrayList<>();

        int maxPerUserPerRoom = visionProperties.maxSsePerUserPerRoom();
        int maxPerRoom = visionProperties.maxSsePerRoom();
        int maxTotal = visionProperties.maxSseTotal();

        registryLock.lock();
        try {
            Map<String, Deque<EmitterEntry>> roomUsers = emittersByRoomAndUser.computeIfAbsent(
                    normalizedRoom,
                    _ -> new ConcurrentHashMap<>()
            );
            Deque<EmitterEntry> userDeque = roomUsers.computeIfAbsent(
                    normalizedUser,
                    _ -> new ArrayDeque<>(maxPerUserPerRoom)
            );
            int currentRoomCount = countRoomLocked(roomUsers);
            boolean replacingSameUser = userDeque.size() >= maxPerUserPerRoom;

            if (!replacingSameUser) {
                if (currentRoomCount >= maxPerRoom) {
                    cleanupEmptyRoomLocked(normalizedRoom, roomUsers, normalizedUser, userDeque);
                    throw new RateLimitExceededException(
                            "Room vision SSE connection capacity exceeded.",
                            5L
                    );
                }
                if (totalActiveEmitters >= maxTotal) {
                    cleanupEmptyRoomLocked(normalizedRoom, roomUsers, normalizedUser, userDeque);
                    throw new RateLimitExceededException(
                            "Global vision SSE connection capacity exceeded.",
                            5L
                    );
                }
            }

            while (userDeque.size() >= maxPerUserPerRoom) {
                EmitterEntry oldest = userDeque.pollFirst();
                if (oldest != null) {
                    totalActiveEmitters = Math.max(0, totalActiveEmitters - 1);
                    evicted.add(oldest.emitter());
                }
            }
            userDeque.addLast(entry);
            totalActiveEmitters++;
        } finally {
            registryLock.unlock();
        }

        for (SseEmitter oldEmitter : evicted) {
            sendSupersededAndComplete(oldEmitter, normalizedRoom);
        }

        emitter.onCompletion(() -> removeEmitter(normalizedRoom, normalizedUser, entry.id()));
        emitter.onTimeout(() -> {
            removeEmitter(normalizedRoom, normalizedUser, entry.id());
            safeComplete(emitter);
        });
        emitter.onError(_ -> removeEmitter(normalizedRoom, normalizedUser, entry.id()));

        try {
            emitter.send(SseEmitter.event().comment("connected"));
        } catch (IOException | IllegalStateException ex) {
            removeEmitter(normalizedRoom, normalizedUser, entry.id());
            safeComplete(emitter);
        }

        return emitter;
    }

    public void publishDeskUpdate(String roomCode, RoomVisionSsePayload payload) {
        publish(roomCode, EVENT_VISION_DESK_UPDATE, payload);
    }

    public void publishCameraStatusUpdate(String roomCode, RoomVisionSsePayload payload) {
        publish(roomCode, EVENT_CAMERA_STATUS_UPDATE, payload);
    }

    private void publish(String roomCode, String eventName, RoomVisionSsePayload payload) {
        if (payload == null) {
            return;
        }
        String normalizedRoom = normalizeRoomKey(roomCode);
        if (normalizedRoom.isEmpty()) {
            return;
        }

        List<UserEmitterRef> snapshot = snapshotRoomEmitters(normalizedRoom);
        if (snapshot.isEmpty()) {
            return;
        }

        String eventId = Long.toString(eventIdSeq.incrementAndGet());
        for (UserEmitterRef ref : snapshot) {
            try {
                ref.entry().emitter().send(
                        SseEmitter.event()
                                .id(eventId)
                                .name(eventName)
                                .data(payload, MediaType.APPLICATION_JSON)
                );
            } catch (IOException | IllegalStateException ex) {
                removeEmitter(normalizedRoom, ref.userKey(), ref.entry().id());
                safeComplete(ref.entry().emitter());
            }
        }
    }

    @Scheduled(fixedDelay = HEARTBEAT_INTERVAL_MS)
    public void sendHeartbeat() {
        List<RoomUserEmitterRef> snapshot = new ArrayList<>();
        registryLock.lock();
        try {
            for (Map.Entry<String, Map<String, Deque<EmitterEntry>>> roomEntry : emittersByRoomAndUser.entrySet()) {
                String roomKey = roomEntry.getKey();
                for (Map.Entry<String, Deque<EmitterEntry>> userEntry : roomEntry.getValue().entrySet()) {
                    String userKey = userEntry.getKey();
                    for (EmitterEntry entry : userEntry.getValue()) {
                        snapshot.add(new RoomUserEmitterRef(roomKey, userKey, entry));
                    }
                }
            }
        } finally {
            registryLock.unlock();
        }
        for (RoomUserEmitterRef ref : snapshot) {
            try {
                ref.entry().emitter().send(SseEmitter.event().comment("heartbeat"));
            } catch (IOException | IllegalStateException ex) {
                removeEmitter(ref.roomKey(), ref.userKey(), ref.entry().id());
                safeComplete(ref.entry().emitter());
            }
        }
    }

    public int activeConnectionCount(String roomCode) {
        String normalizedRoom = normalizeRoomKey(roomCode);
        if (normalizedRoom.isEmpty()) {
            return 0;
        }
        registryLock.lock();
        try {
            Map<String, Deque<EmitterEntry>> roomUsers = emittersByRoomAndUser.get(normalizedRoom);
            return roomUsers == null ? 0 : countRoomLocked(roomUsers);
        } finally {
            registryLock.unlock();
        }
    }

    public int activeConnectionCount(String roomCode, String userKey) {
        String normalizedRoom = normalizeRoomKey(roomCode);
        String normalizedUser = normalizeUserKey(userKey);
        if (normalizedRoom.isEmpty() || normalizedUser.isEmpty()) {
            return 0;
        }
        registryLock.lock();
        try {
            Map<String, Deque<EmitterEntry>> roomUsers = emittersByRoomAndUser.get(normalizedRoom);
            if (roomUsers == null) {
                return 0;
            }
            Deque<EmitterEntry> deque = roomUsers.get(normalizedUser);
            return deque == null ? 0 : deque.size();
        } finally {
            registryLock.unlock();
        }
    }

    public int totalActiveConnectionCount() {
        registryLock.lock();
        try {
            return totalActiveEmitters;
        } finally {
            registryLock.unlock();
        }
    }

    @PreDestroy
    public void shutdown() {
        List<SseEmitter> all = new ArrayList<>();
        registryLock.lock();
        try {
            for (Map<String, Deque<EmitterEntry>> roomUsers : emittersByRoomAndUser.values()) {
                for (Deque<EmitterEntry> deque : roomUsers.values()) {
                    for (EmitterEntry entry : deque) {
                        all.add(entry.emitter());
                    }
                }
            }
            emittersByRoomAndUser.clear();
            totalActiveEmitters = 0;
        } finally {
            registryLock.unlock();
        }
        for (SseEmitter emitter : all) {
            safeComplete(emitter);
        }
    }

    private List<UserEmitterRef> snapshotRoomEmitters(String normalizedRoom) {
        List<UserEmitterRef> snapshot = new ArrayList<>();
        registryLock.lock();
        try {
            Map<String, Deque<EmitterEntry>> roomUsers = emittersByRoomAndUser.get(normalizedRoom);
            if (roomUsers == null) {
                return List.of();
            }
            for (Map.Entry<String, Deque<EmitterEntry>> userEntry : roomUsers.entrySet()) {
                for (EmitterEntry entry : userEntry.getValue()) {
                    snapshot.add(new UserEmitterRef(userEntry.getKey(), entry));
                }
            }
        } finally {
            registryLock.unlock();
        }
        return snapshot;
    }

    private void removeEmitter(String normalizedRoom, String normalizedUser, long emitterId) {
        registryLock.lock();
        try {
            Map<String, Deque<EmitterEntry>> roomUsers = emittersByRoomAndUser.get(normalizedRoom);
            if (roomUsers == null) {
                return;
            }
            Deque<EmitterEntry> deque = roomUsers.get(normalizedUser);
            if (deque == null) {
                return;
            }
            if (deque.removeIf(item -> item.id() == emitterId)) {
                totalActiveEmitters = Math.max(0, totalActiveEmitters - 1);
            }
            cleanupEmptyRoomLocked(normalizedRoom, roomUsers, normalizedUser, deque);
        } finally {
            registryLock.unlock();
        }
    }

    private void cleanupEmptyRoomLocked(
            String normalizedRoom,
            Map<String, Deque<EmitterEntry>> roomUsers,
            String normalizedUser,
            Deque<EmitterEntry> deque
    ) {
        if (deque.isEmpty()) {
            roomUsers.remove(normalizedUser);
        }
        if (roomUsers.isEmpty()) {
            emittersByRoomAndUser.remove(normalizedRoom);
        }
    }

    private static int countRoomLocked(Map<String, Deque<EmitterEntry>> roomUsers) {
        int count = 0;
        for (Deque<EmitterEntry> deque : roomUsers.values()) {
            count += deque.size();
        }
        return count;
    }

    private void sendSupersededAndComplete(SseEmitter oldEmitter, String roomCode) {
        RoomVisionSsePayload payload = new RoomVisionSsePayload(
                EVENT_SUPERSEDED,
                roomCode,
                null,
                null,
                false,
                Instant.now(clock),
                null,
                null,
                List.of()
        );
        String eventId = Long.toString(eventIdSeq.incrementAndGet());
        try {
            oldEmitter.send(
                    SseEmitter.event()
                            .id(eventId)
                            .name(EVENT_SUPERSEDED)
                            .data(payload, MediaType.APPLICATION_JSON)
            );
        } catch (IOException | IllegalStateException ex) {
            log.debug("Failed to deliver room vision superseded event: {}", ex.getMessage());
        }
        safeComplete(oldEmitter);
    }

    private static void safeComplete(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (IllegalStateException ex) {
            log.debug("Room vision SSE emitter already completed: {}", ex.getMessage());
        }
    }

    private static String normalizeRoomKey(String roomCode) {
        return roomCode == null ? "" : roomCode.trim().toUpperCase(Locale.ROOT);
    }

    private static String normalizeUserKey(String userKey) {
        return userKey == null ? "" : userKey.trim();
    }

    private record EmitterEntry(long id, SseEmitter emitter) {
    }

    private record UserEmitterRef(String userKey, EmitterEntry entry) {
    }

    private record RoomUserEmitterRef(String roomKey, String userKey, EmitterEntry entry) {
    }
}
