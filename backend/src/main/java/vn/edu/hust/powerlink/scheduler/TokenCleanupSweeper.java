package vn.edu.hust.powerlink.scheduler;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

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

    private static final String DELETE_EMAIL_VERIFICATION_BATCH_SQL = """
            DELETE FROM email_verification_tokens
            WHERE id IN (
                SELECT id
                FROM email_verification_tokens
                WHERE expires_at < :cutoff
                   OR (used_at IS NOT NULL AND used_at < :cutoff)
                ORDER BY id ASC
                LIMIT :batchSize
            )
            """;

    private static final String DELETE_STALE_UNVERIFIED_USERS_SQL = """
            DELETE FROM app_users
            WHERE id IN (
                SELECT id
                FROM app_users
                WHERE email_verified = FALSE
                  AND role = 'ROLE_STUDENT'
                  AND created_at < :userCutoff
                  AND NOT EXISTS (
                      SELECT 1
                      FROM email_verification_tokens evt
                      WHERE evt.user_id = app_users.id
                        AND evt.used_at IS NULL
                        AND evt.expires_at > :now
                  )
                ORDER BY id ASC
                LIMIT :batchSize
            )
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;
    private final TransactionTemplate transactionTemplate;
    private final PowerlinkSchedulerProperties properties;
    private final Clock clock;
    private final long verificationTtlHours;

    public TokenCleanupSweeper(
            NamedParameterJdbcTemplate jdbcTemplate,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock
    ) {
        this(
                jdbcTemplate,
                transactionTemplate,
                properties,
                clock,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS
        );
    }

    @Autowired
    public TokenCleanupSweeper(
            NamedParameterJdbcTemplate jdbcTemplate,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock,
            PowerlinkSecurityProperties securityProperties
    ) {
        this(
                jdbcTemplate,
                transactionTemplate,
                properties,
                clock,
                securityProperties.effectiveEmailVerificationTtlHours()
        );
    }

    private TokenCleanupSweeper(
            NamedParameterJdbcTemplate jdbcTemplate,
            TransactionTemplate transactionTemplate,
            PowerlinkSchedulerProperties properties,
            Clock clock,
            long verificationTtlHours
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.transactionTemplate = transactionTemplate;
        this.properties = properties;
        this.clock = clock;
        this.verificationTtlHours = verificationTtlHours;
    }

    @Scheduled(fixedDelayString = "${powerlink.scheduler.token-cleanup-fixed-delay-ms:3600000}")
    public int sweepOnce() {
        Instant now = Instant.now(clock);
        Instant cutoff = now.minus(RETENTION);
        Instant userCutoff = now.minus(Duration.ofHours(verificationTtlHours));
        int batchSize = properties.batchSize();
        int totalDeleted = 0;

        totalDeleted += purgeTableInBatches(DELETE_REFRESH_BATCH_SQL, cutoff, batchSize);
        totalDeleted += purgeTableInBatches(DELETE_RESET_BATCH_SQL, cutoff, batchSize);
        totalDeleted += purgeTableInBatches(DELETE_EMAIL_VERIFICATION_BATCH_SQL, cutoff, batchSize);
        totalDeleted += purgeStaleUnverifiedUsers(now, userCutoff, batchSize);

        if (totalDeleted > 0) {
            log.debug("Cleaned up {} expired/revoked auth tokens or stale unverified users older than {}.",
                    totalDeleted, cutoff);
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

    private int purgeStaleUnverifiedUsers(Instant now, Instant userCutoff, int batchSize) {
        int total = 0;
        OffsetDateTime nowTime = JdbcTimeConverters.toOffsetDateTime(now);
        OffsetDateTime userCutoffTime = JdbcTimeConverters.toOffsetDateTime(userCutoff);
        for (int batch = 0; batch < MAX_BATCHES_PER_TICK; batch++) {
            Integer deletedObj = transactionTemplate.execute(status -> jdbcTemplate.update(
                    DELETE_STALE_UNVERIFIED_USERS_SQL,
                    new MapSqlParameterSource()
                            .addValue("now", nowTime)
                            .addValue("userCutoff", userCutoffTime)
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
