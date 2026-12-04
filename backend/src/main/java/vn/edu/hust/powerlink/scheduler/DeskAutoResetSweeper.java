package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.ConcurrentNavigableMap;
import java.util.concurrent.ConcurrentSkipListMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.CacheManager;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.outlet.DeskStatus;

@Component
public class DeskAutoResetSweeper {

    private static final Logger log = LoggerFactory.getLogger(DeskAutoResetSweeper.class);
    private static final int MAX_BATCHES_PER_TICK = 20;

    private final DeskSweeperRepository deskSweeperRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final TransactionTemplate transactionTemplate;
    private final CacheManager cacheManager;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;

    public DeskAutoResetSweeper(
            DeskSweeperRepository deskSweeperRepository,
            DeskMutationRepository deskMutationRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this.deskSweeperRepository = deskSweeperRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.transactionTemplate = transactionTemplate;
        this.cacheManager = cacheManager;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${powerlink.scheduler.desk-auto-reset-fixed-delay-ms:30000}")
    public int sweepOnce() {
        Instant now = Instant.now(clock);
        int batchSize = properties.batchSize();
        int totalProcessed = 0;

        try {
            for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
                Integer processedObj = transactionTemplate.execute(status -> sweepBatch(now, batchSize));
                int processed = processedObj == null ? 0 : processedObj;
                totalProcessed += processed;
                if (processed < batchSize) {
                    break;
                }
            }
        } finally {
            if (totalProcessed > 0) {
                // Evict topology caches in finally so committed earlier batches stay visible if a later batch fails.
                PostCommitCacheEvictor.clearNow(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
                log.debug("Auto-reset {} stale desk sessions and evicted topology caches.", totalProcessed);
            }
        }
        return totalProcessed;
    }

    int sweepBatch(Instant now, int batchSize) {
        List<DeskSweeperRepository.ExpiredDeskSessionCandidate> expired =
                deskSweeperRepository.claimExpiredDeskSessions(now, batchSize);
        if (expired.isEmpty()) {
            return 0;
        }

        List<Long> sessionIds = expired.stream()
                .map(candidate -> candidate.sessionId())
                .toList();
        int updated = deskSweeperRepository.markSessionsAutoReset(sessionIds, now);

        ConcurrentNavigableMap<Long, DeskResetAggregate> byDesk = new ConcurrentSkipListMap<>();
        for (DeskSweeperRepository.ExpiredDeskSessionCandidate candidate : expired) {
            byDesk.merge(
                    candidate.deskId(),
                    new DeskResetAggregate(candidate.portCount(), candidate.hasOutlet(), candidate.deskStatus()),
                    (left, right) -> new DeskResetAggregate(
                            left.portCount() + right.portCount(),
                            left.hasOutlet(),
                            left.deskStatus()
                    )
            );
        }

        List<DeskMutationRepository.DeskPortResetTarget> targets = byDesk.entrySet().stream()
                .filter(entry -> entry.getValue().hasOutlet()
                        && entry.getValue().deskStatus() != DeskStatus.MAINTENANCE)
                .map(entry -> new DeskMutationRepository.DeskPortResetTarget(
                        entry.getKey(),
                        entry.getValue().portCount()
                ))
                .toList();

        if (targets.size() == 1) {
            DeskMutationRepository.DeskPortResetTarget single = targets.getFirst();
            List<Long> releasedPortIds =
                    deskMutationRepository.releaseInUseOutletPorts(single.deskId(), single.portCount());
            deskMutationRepository.restoreDeskPorts(single.deskId(), releasedPortIds.size(), now);
        } else if (!targets.isEmpty()) {
            deskMutationRepository.batchReleaseAndRestoreDesks(targets, now);
        }
        return updated;
    }

    private record DeskResetAggregate(int portCount, boolean hasOutlet, DeskStatus deskStatus) {
    }
}
