package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.lending.LendingEventType;
import vn.edu.hust.powerlink.lending.LendingRepository;
import vn.edu.hust.powerlink.lending.LendingStateChangedEvent;

@Component
public class OverdueLoanSweeper {

    private static final Logger log = LoggerFactory.getLogger(OverdueLoanSweeper.class);
    private static final int MAX_BATCHES_PER_TICK = 20;

    private final LendingRepository lendingRepository;
    private final TransactionTemplate transactionTemplate;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;
    private final ApplicationEventPublisher eventPublisher;

    public OverdueLoanSweeper(
            LendingRepository lendingRepository,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this(
                lendingRepository,
                transactionTemplate,
                properties,
                clock,
                _ -> {}
        );
    }

    @Autowired
    public OverdueLoanSweeper(
            LendingRepository lendingRepository,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock,
            ApplicationEventPublisher eventPublisher
    ) {
        this.lendingRepository = lendingRepository;
        this.transactionTemplate = transactionTemplate;
        this.properties = properties;
        this.clock = clock;
        this.eventPublisher = eventPublisher;
    }

    @Scheduled(fixedDelayString = "${powerlink.scheduler.overdue-loan-fixed-delay-ms:30000}")
    public int sweepOnce() {
        Instant now = Instant.now(clock);
        int batchSize = properties.batchSize();
        int totalProcessed = 0;

        for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
            SweptLoanBatch swept = transactionTemplate.execute(_ -> sweepBatchAndCollect(now, batchSize));
            int processed = swept == null ? 0 : swept.updatedCount();
            totalProcessed += processed;
            if (swept != null && swept.updatedCount() > 0) {
                for (LendingRepository.OverdueLoanCandidate candidate : swept.candidates()) {
                    if (candidate.studentCode() != null && !candidate.studentCode().isBlank()) {
                        eventPublisher.publishEvent(new LendingStateChangedEvent(
                                candidate.studentCode(),
                                LendingEventType.LOAN_OVERDUE,
                                null,
                                candidate.loanId(),
                                candidate.counterCode(),
                                candidate.batterySerial(),
                                now
                        ));
                    }
                }
            }
            if (processed < batchSize) {
                break;
            }
        }

        if (totalProcessed > 0) {
            log.debug("Marked {} active loans as OVERDUE.", totalProcessed);
        }
        return totalProcessed;
    }

    int sweepBatch(Instant now, int batchSize) {
        return sweepBatchAndCollect(now, batchSize).updatedCount();
    }

    private SweptLoanBatch sweepBatchAndCollect(Instant now, int batchSize) {
        List<LendingRepository.OverdueLoanCandidate> candidates =
                lendingRepository.claimOverdueLoanCandidates(now, batchSize);
        if (!candidates.isEmpty()) {
            List<Long> overdueIds = candidates.stream()
                    .map(candidate -> candidate.loanId())
                    .toList();
            int updated = lendingRepository.markLoansOverdue(overdueIds);
            return new SweptLoanBatch(updated, updated > 0 ? candidates : List.of());
        }

        List<Long> overdueIds = lendingRepository.claimOverdueLoans(now, batchSize);
        if (overdueIds.isEmpty()) {
            return new SweptLoanBatch(0, List.of());
        }
        int updated = lendingRepository.markLoansOverdue(overdueIds);
        return new SweptLoanBatch(updated, List.of());
    }

    private record SweptLoanBatch(
            int updatedCount,
            List<LendingRepository.OverdueLoanCandidate> candidates
    ) {
    }
}
