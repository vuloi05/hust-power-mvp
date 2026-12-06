package vn.edu.hust.powerlink.scheduler;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.outlet.DeskStatus;

@Repository
public class DeskSweeperRepository {

    private static final String PARAM_NOW = "now";
    private static final String PARAM_DESK_IDS = "deskIds";
    private static final long DEFAULT_CONSENSUS_WINDOW_SECONDS = 3600L;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public DeskSweeperRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<ExpiredDeskSessionCandidate> claimExpiredDeskSessions(Instant now, int batchSize) {
        String sql = """
                SELECT ds.id AS session_id,
                       ds.desk_id,
                       ds.port_count,
                       d.has_outlet,
                       d.status AS desk_status
                FROM desk_sessions ds
                JOIN desks d ON d.id = ds.desk_id
                WHERE ds.status = 'ACTIVE'
                  AND ds.auto_reset_at <= :now
                ORDER BY ds.auto_reset_at ASC, ds.id ASC
                LIMIT :batchSize
                FOR UPDATE OF ds, d SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> new ExpiredDeskSessionCandidate(
                        rs.getLong("session_id"),
                        rs.getLong("desk_id"),
                        rs.getInt("port_count"),
                        rs.getBoolean("has_outlet"),
                        DeskStatus.valueOf(rs.getString("desk_status"))
                )
        );
    }

    public int markSessionsAutoReset(List<Long> sessionIds, Instant now) {
        if (sessionIds.isEmpty()) {
            return 0;
        }
        String sql = """
                UPDATE desk_sessions
                SET status = 'AUTO_RESET',
                    ended_at = :now
                WHERE id IN (:sessionIds)
                  AND status = 'ACTIVE'
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("sessionIds", sessionIds)
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC));
        return jdbcTemplate.update(sql, params);
    }

    public List<Long> claimExpiredCrowdOverrideDeskIds(Instant now, int batchSize) {
        String sql = """
                SELECT d.id
                FROM desks d
                WHERE d.has_outlet = TRUE
                  AND d.crowd_override_status IN ('IN_USE', 'MAINTENANCE')
                  AND d.crowd_override_expires_at IS NOT NULL
                  AND d.crowd_override_expires_at <= :now
                  AND NOT EXISTS (
                      SELECT 1
                      FROM desk_sessions ds
                      WHERE ds.desk_id = d.id
                        AND ds.status = 'ACTIVE'
                  )
                ORDER BY d.crowd_override_expires_at ASC, d.id ASC
                LIMIT :batchSize
                FOR UPDATE OF d SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.queryForList(sql, params, Long.class);
    }

    public int clearCrowdOverrideDesks(List<Long> deskIds, Instant now) {
        if (deskIds.isEmpty()) {
            return 0;
        }
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_IDS, deskIds)
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC));
        int updated = jdbcTemplate.update(
                """
                UPDATE desks
                SET status = 'AVAILABLE',
                    free_ports = total_ports,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL,
                    last_verified_at = :now
                WHERE id IN (:deskIds)
                  AND has_outlet = TRUE
                """,
                params
        );
        jdbcTemplate.update(
                "UPDATE outlet_ports SET status = 'AVAILABLE' WHERE desk_id IN (:deskIds)",
                new MapSqlParameterSource(PARAM_DESK_IDS, deskIds)
        );
        return updated;
    }

    public int expireCrowdOverrideDesks(List<Long> deskIds, Instant now) {
        if (deskIds.isEmpty()) {
            return 0;
        }
        int updated = clearCrowdOverrideDesks(deskIds, now);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_IDS, deskIds)
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC));
        jdbcTemplate.update(
                """
                UPDATE desk_reports
                SET status = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN status
                        ELSE 'DISMISSED'
                    END,
                    consensus_active = FALSE,
                    resolved_at = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN resolved_at
                        ELSE :now
                    END,
                    resolved_by = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN resolved_by
                        ELSE 'system_override_reset'
                    END,
                    resolution_note = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN resolution_note
                        ELSE 'Auto-closed after crowd override expired'
                    END
                WHERE desk_id IN (:deskIds)
                  AND status = 'OPEN'
                  AND consensus_active = TRUE
                  AND created_at <= :now
                """,
                params
        );
        return updated;
    }

    public List<Long> dismissExpiredOpenReports(Instant now, int batchSize) {
        return dismissExpiredOpenReports(
                now,
                now.minusSeconds(DEFAULT_CONSENSUS_WINDOW_SECONDS),
                batchSize
        );
    }

    public List<Long> dismissExpiredOpenReports(Instant now, Instant nullExpiryCutoff, int batchSize) {
        String sql = """
                WITH expired AS (
                    SELECT id
                    FROM desk_reports
                    WHERE status = 'OPEN'
                      AND consensus_active = TRUE
                      AND (
                          (expires_at IS NOT NULL AND expires_at <= :now)
                          OR (expires_at IS NULL AND created_at <= :nullExpiryCutoff)
                      )
                    ORDER BY COALESCE(expires_at, created_at) ASC, id ASC
                    LIMIT :batchSize
                    FOR UPDATE SKIP LOCKED
                )
                UPDATE desk_reports dr
                SET status = CASE
                        WHEN dr.reported_status = 'MAINTENANCE' THEN dr.status
                        ELSE 'DISMISSED'
                    END,
                    consensus_active = FALSE,
                    resolved_at = CASE
                        WHEN dr.reported_status = 'MAINTENANCE' THEN dr.resolved_at
                        ELSE :now
                    END,
                    resolved_by = CASE
                        WHEN dr.reported_status = 'MAINTENANCE' THEN dr.resolved_by
                        ELSE 'system_ttl'
                    END,
                    resolution_note = CASE
                        WHEN dr.reported_status = 'MAINTENANCE' THEN dr.resolution_note
                        ELSE 'Expired after report window'
                    END
                FROM expired
                WHERE dr.id = expired.id
                RETURNING dr.desk_id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .addValue("nullExpiryCutoff", OffsetDateTime.ofInstant(nullExpiryCutoff, ZoneOffset.UTC))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.queryForList(sql, params, Long.class);
    }

    public List<Long> claimUnsupportedCrowdOverrideDeskIds(
            List<Long> deskIds,
            Instant windowStart,
            Instant now,
            int threshold
    ) {
        if (deskIds.isEmpty()) {
            return List.of();
        }
        String sql = """
                SELECT d.id
                FROM desks d
                WHERE d.id IN (:deskIds)
                  AND d.has_outlet = TRUE
                  AND d.crowd_override_status IN ('IN_USE', 'MAINTENANCE')
                  AND NOT EXISTS (
                      SELECT 1
                      FROM desk_sessions ds
                      WHERE ds.desk_id = d.id
                        AND ds.status = 'ACTIVE'
                  )
                  AND (
                      SELECT COUNT(DISTINCT dr.student_code)::INT
                      FROM desk_reports dr
                      WHERE dr.desk_id = d.id
                        AND dr.status = 'OPEN'
                        AND dr.consensus_active = TRUE
                        AND dr.reported_status = d.crowd_override_status
                        AND dr.created_at >= :windowStart
                        AND (
                            (dr.expires_at IS NOT NULL AND dr.expires_at > :now)
                            OR (dr.expires_at IS NULL AND dr.created_at > :windowStart)
                        )
                  ) < :threshold
                ORDER BY d.id ASC
                FOR UPDATE OF d SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_IDS, deskIds)
                .addValue("windowStart", OffsetDateTime.ofInstant(windowStart, ZoneOffset.UTC))
                .addValue(PARAM_NOW, OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .addValue("threshold", threshold);
        return jdbcTemplate.queryForList(sql, params, Long.class);
    }

    public record ExpiredDeskSessionCandidate(
            long sessionId,
            long deskId,
            int portCount,
            boolean hasOutlet,
            DeskStatus deskStatus
    ) {
    }
}
