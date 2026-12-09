package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentNavigableMap;
import java.util.concurrent.ConcurrentSkipListMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.lending.LendingEventType;
import vn.edu.hust.powerlink.lending.LendingRepository;
import vn.edu.hust.powerlink.lending.LendingStateChangedEvent;

@Component
public class HoldExpirySweeper {

    private static final Logger log = LoggerFactory.getLogger(HoldExpirySweeper.class);
    private static final int MAX_BATCHES_PER_TICK = 20;

    private final LendingRepository lendingRepository;
    private final TransactionTemplate transactionTemplate;
    private final CacheManager cacheManager;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;
    private final ApplicationEventPublisher eventPublisher;

    public HoldExpirySweeper(
            LendingRepository lendingRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this(
                lendingRepository,
                transactionTemplate,
                cacheManager,
                properties,
                clock,
                _ -> {}
        );
    }

    @Autowired
    public HoldExpirySweeper(
            LendingRepository lendingRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            PowerlinkSchedulerProperties properties,
            Clock clock,
            ApplicationEventPublisher eventPublisher
    ) {
        this.lendingRepository = lendingRepository;
        this.transactionTemplate = transactionTemplate;
        this.cacheManager = cacheManager;
        this.properties = properties;
        this.clock = clock;
        this.eventPublisher = eventPublisher;
    }

    @Scheduled(fixedDelayString = "${powerlink.scheduler.hold-expiry-fixed-delay-ms:15000}")
    public int sweepOnce() {
        Instant now = Instant.now(clock);
        int batchSize = properties.batchSize();
        int totalProcessed = 0;

        try {
            for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
                SweptHoldBatch swept = transactionTemplate.execute(_ -> sweepBatchAndCollect(now, batchSize));
                int processed = swept == null ? 0 : swept.updatedCount();
                totalProcessed += processed;
                if (swept != null && swept.updatedCount() > 0) {
                    for (LendingRepository.ExpiredHoldCandidate candidate : swept.candidates()) {
                        if (candidate.studentCode() != null && !candidate.studentCode().isBlank()) {
                            eventPublisher.publishEvent(new LendingStateChangedEvent(
                                    candidate.studentCode(),
                                    LendingEventType.HOLD_EXPIRED,
                                    candidate.holdId(),
                                    null,
                                    candidate.counterCode(),
                                    null,
                                    now
                            ));
                        }
                    }
                }
                if (processed < batchSize) {
                    break;
                }
            }
        } finally {
            if (totalProcessed > 0) {
                // Evict counter cache in finally so committed earlier batches stay visible even if a later batch fails.
                PostCommitCacheEvictor.clearNow(cacheManager, CacheNames.COUNTERS);
                log.debug("Expired {} stale power holds and evicted counters cache.", totalProcessed);
            }
        }
        return totalProcessed;
    }

    int sweepBatch(Instant now, int batchSize) {
        return sweepBatchAndCollect(now, batchSize).updatedCount();
    }

    private SweptHoldBatch sweepBatchAndCollect(Instant now, int batchSize) {
        List<LendingRepository.ExpiredHoldCandidate> expired =
                lendingRepository.claimExpiredHolds(now, batchSize);
        if (expired.isEmpty()) {
            return new SweptHoldBatch(0, List.of());
        }

        List<Long> holdIds = expired.stream()
                .map(candidate -> candidate.holdId())
                .toList();
        int updated = lendingRepository.markHoldsExpired(holdIds);

        ConcurrentNavigableMap<Long, int[]> deltasByCounter = new ConcurrentSkipListMap<>();
        for (LendingRepository.ExpiredHoldCandidate candidate : expired) {
            int[] counts = deltasByCounter.computeIfAbsent(candidate.counterId(), _ -> new int[2]);
            counts[0] += 1;
            if (candidate.needExtensionCord()) {
                counts[1] += 1;
            }
        }

        lendingRepository.lockCountersByIdsOrdered(List.copyOf(deltasByCounter.keySet()));
        for (Map.Entry<Long, int[]> entry : deltasByCounter.entrySet()) {
            int[] counts = entry.getValue();
            lendingRepository.restoreCounterStock(entry.getKey(), counts[0], counts[1]);
        }
        return new SweptHoldBatch(updated, updated > 0 ? expired : List.of());
    }

    private record SweptHoldBatch(
            int updatedCount,
            List<LendingRepository.ExpiredHoldCandidate> candidates
    ) {
    }
}
