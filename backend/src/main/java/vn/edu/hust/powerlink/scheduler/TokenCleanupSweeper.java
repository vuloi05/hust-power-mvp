package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;

@Component
public class TokenCleanupSweeper {

    private static final Logger log = LoggerFactory.getLogger(TokenCleanupSweeper.class);
    private static final int MAX_BATCHES_PER_TICK = 20;
    private static final Duration RETENTION = Duration.ofDays(7);

    private static final String DELETE_REFRESH_BATCH_SQL = """
            DELETE FROM user_refresh_tokens
            WHERE id IN (
                SELECT id
                FROM user_refresh_tokens
                WHERE expires_at < :cutoff
                   OR (revoked_at IS NOT NULL AND revoked_at < :cutoff)
                ORDER BY id ASC
                LIMIT :batchSize
            )
            """;

    private static final String DELETE_RESET_BATCH_SQL = """
            DELETE FROM password_reset_tokens
            WHERE id IN (
                SELECT id
                FROM password_reset_tokens
                WHERE expires_at < :cutoff
                   OR (used_at IS NOT NULL AND used_at < :cutoff)
                ORDER BY id ASC
                LIMIT :batchSize
            )
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;
    private final TransactionTemplate transactionTemplate;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;

    public TokenCleanupSweeper(
            NamedParameterJdbcTemplate jdbcTemplate,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.transactionTemplate = transactionTemplate;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${powerlink.scheduler.token-cleanup-fixed-delay-ms:3600000}")
    public int sweepOnce() {
        Instant cutoff = Instant.now(clock).minus(RETENTION);
        int batchSize = properties.batchSize();
        int totalDeleted = 0;

        totalDeleted += purgeTableInBatches(DELETE_REFRESH_BATCH_SQL, cutoff, batchSize);
        totalDeleted += purgeTableInBatches(DELETE_RESET_BATCH_SQL, cutoff, batchSize);

        if (totalDeleted > 0) {
            log.debug("Cleaned up {} expired/revoked auth tokens older than {}.", totalDeleted, cutoff);
        }
        return totalDeleted;
    }

    private int purgeTableInBatches(String sql, Instant cutoff, int batchSize) {
        int total = 0;
        OffsetDateTime cutoffTime = JdbcTimeConverters.toOffsetDateTime(cutoff);
        for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
            Integer deletedObj = transactionTemplate.execute(status -> jdbcTemplate.update(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("cutoff", cutoffTime)
                            .addValue("batchSize", batchSize)
            ));
            int deleted = deletedObj == null ? 0 : deletedObj;
            total += deleted;
            if (deleted < batchSize) {
                break;
            }
        }
        return total;
    }
}
