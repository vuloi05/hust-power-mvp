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

    public record ExpiredDeskSessionCandidate(
            long sessionId,
            long deskId,
            int portCount,
            boolean hasOutlet,
            DeskStatus deskStatus
    ) {
    }
}
