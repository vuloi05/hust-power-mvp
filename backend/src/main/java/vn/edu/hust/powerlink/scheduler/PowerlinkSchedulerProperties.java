package vn.edu.hust.powerlink.scheduler;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "powerlink.scheduler")
public record PowerlinkSchedulerProperties(
        boolean enabled,
        int batchSize,
        long holdExpiryFixedDelayMs,
        long overdueLoanFixedDelayMs,
        long deskAutoResetFixedDelayMs
) {
    private static final int DEFAULT_BATCH_SIZE = 100;
    private static final long DEFAULT_HOLD_DELAY_MS = 15_000L;
    private static final long DEFAULT_LOAN_DELAY_MS = 30_000L;
    private static final long DEFAULT_DESK_DELAY_MS = 30_000L;

    public PowerlinkSchedulerProperties {
        batchSize = batchSize > 0 ? batchSize : DEFAULT_BATCH_SIZE;
        holdExpiryFixedDelayMs = holdExpiryFixedDelayMs > 0
                ? holdExpiryFixedDelayMs : DEFAULT_HOLD_DELAY_MS;
        overdueLoanFixedDelayMs = overdueLoanFixedDelayMs > 0
                ? overdueLoanFixedDelayMs : DEFAULT_LOAN_DELAY_MS;
        deskAutoResetFixedDelayMs = deskAutoResetFixedDelayMs > 0
                ? deskAutoResetFixedDelayMs : DEFAULT_DESK_DELAY_MS;
    }
}
