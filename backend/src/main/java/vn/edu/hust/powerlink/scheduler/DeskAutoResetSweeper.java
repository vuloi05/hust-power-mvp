package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentNavigableMap;
import java.util.concurrent.ConcurrentSkipListMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkOutletProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.outlet.DeskStatus;

@Component
public class DeskAutoResetSweeper {

    private static final Logger log = LoggerFactory.getLogger(DeskAutoResetSweeper.class);
    private static final int MAX_BATCHES_PER_TICK = 20;
    private static final long SECONDS_PER_MINUTE = 60L;

    private final DeskSweeperRepository deskSweeperRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final TransactionTemplate transactionTemplate;
    private final CacheManager cacheManager;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;
    private final PowerlinkOutletProperties outletProperties;

    public DeskAutoResetSweeper(
            DeskSweeperRepository deskSweeperRepository,
            DeskMutationRepository deskMutationRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this(
                deskSweeperRepository,
                deskMutationRepository,
                transactionTemplate,
                cacheManager,
                properties,
                clock,
                new PowerlinkOutletProperties()
        );
    }

    @Autowired
    public DeskAutoResetSweeper(
            DeskSweeperRepository deskSweeperRepository,
            DeskMutationRepository deskMutationRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            PowerlinkSchedulerProperties properties,
            Clock clock,
            PowerlinkOutletProperties outletProperties
    ) {
        this.deskSweeperRepository = deskSweeperRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.transactionTemplate = transactionTemplate;
        this.cacheManager = cacheManager;
        this.properties = properties;
        this.clock = clock;
        this.outletProperties = outletProperties != null ? outletProperties : new PowerlinkOutletProperties();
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
            for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
                Integer expiredOverridesObj = transactionTemplate.execute(
                        status -> sweepCrowdOverrideBatch(now, batchSize)
                );
                int expiredOverrides = expiredOverridesObj == null ? 0 : expiredOverridesObj;
                totalProcessed += expiredOverrides;
                if (expiredOverrides < batchSize) {
                    break;
                }
            }
            Instant consensusWindowCutoff = now.minusSeconds(
                    outletProperties.consensusWindowMinutes() * SECONDS_PER_MINUTE
            );
            Set<Long> reportAffectedDeskIds = new LinkedHashSet<>();
            for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
                List<Long> dismissedDeskIds = transactionTemplate.execute(
                        status -> deskSweeperRepository.dismissExpiredOpenReports(
                                now,
                                consensusWindowCutoff,
                                batchSize
                        )
                );
                int dismissedCount = dismissedDeskIds == null ? 0 : dismissedDeskIds.size();
                totalProcessed += dismissedCount;
                if (dismissedDeskIds != null) {
                    reportAffectedDeskIds.addAll(dismissedDeskIds);
                }
                if (dismissedCount < batchSize) {
                    break;
                }
            }
            if (!reportAffectedDeskIds.isEmpty()) {
                List<Long> sortedDeskIds = reportAffectedDeskIds.stream().sorted().toList();
                Integer reEvaluatedObj = transactionTemplate.execute(status -> {
                    List<Long> unsupported = deskSweeperRepository.claimUnsupportedCrowdOverrideDeskIds(
                            sortedDeskIds,
                            consensusWindowCutoff,
                            now,
                            outletProperties.reportConsensusThreshold()
                    );
                    if (unsupported.isEmpty()) {
                        return 0;
                    }
                    return deskSweeperRepository.clearCrowdOverrideDesks(unsupported, now);
                });
                if (reEvaluatedObj != null) {
                    totalProcessed += reEvaluatedObj;
                }
            }
        } finally {
            if (totalProcessed > 0) {
                // Evict topology caches in finally so committed earlier batches stay visible if a later batch fails.
                PostCommitCacheEvictor.clearNow(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
                log.debug("Auto-reset {} stale desk items and evicted topology caches.", totalProcessed);
            }
        }
        return totalProcessed;
    }

    int sweepCrowdOverrideBatch(Instant now, int batchSize) {
        List<Long> deskIds = deskSweeperRepository.claimExpiredCrowdOverrideDeskIds(now, batchSize);
        if (deskIds.isEmpty()) {
            return 0;
        }
        return deskSweeperRepository.expireCrowdOverrideDesks(deskIds, now);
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
