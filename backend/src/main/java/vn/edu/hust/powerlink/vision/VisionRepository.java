package vn.edu.hust.powerlink.vision;

import java.math.BigDecimal;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.SqlTypeValue;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;

@Repository
public class VisionRepository {

    private static final String PARAM_ROOM_CODE = "roomCode";
    private static final String PARAM_CAMERA_CODE = "cameraCode";
    private static final String PARAM_CAMERA_ID = "cameraId";
    private static final String PARAM_ROOM_ID = "roomId";
    private static final String PARAM_ROOM_IDS = "roomIds";
    private static final String PARAM_DESK_ID = "deskId";
    private static final String PARAM_NOW = "now";
    private static final String PARAM_HEALTH_STATUS = "healthStatus";
    private static final String PARAM_OBSERVED_AT = "observedAt";
    private static final String PARAM_LOOP_EPOCH_AT = "loopEpochAt";
    private static final String PARAM_LOOP_DURATION_MS = "loopDurationMs";
    private static final String COL_CAMERA_ID = "camera_id";

    private static final String CAMERA_SELECT_COLUMNS = """
            SELECT rc.id AS camera_id,
                   rc.room_id,
                   r.code AS room_code,
                   (r.view_only OR NOT b.powerlink_enabled) AS room_view_only,
                   rc.camera_code,
                   rc.source_kind,
                   rc.enabled,
                   rc.blur_enforced,
                   rc.notice_text_vi,
                   rc.notice_text_en,
                   rc.notice_text_ja,
                   rc.loop_duration_ms,
                   rc.loop_epoch_at,
                   rc.last_heartbeat_at,
                   rc.health_status,
                   rc.updated_by,
                   rc.updated_at
            FROM room_cameras rc
            JOIN rooms r ON r.id = rc.room_id
            JOIN buildings b ON b.id = r.building_id
            """;

    private static final String DESK_STATE_COLUMNS = """
            SELECT vds.desk_id,
                   vds.camera_id,
                   vds.monitored,
                   vds.vision_status,
                   vds.confidence,
                   vds.polygon_json,
                   vds.last_event_seq,
                   vds.observed_at,
                   vds.free_since,
                   vds.advisory_flag,
                   vds.updated_at
            FROM vision_desk_states vds
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public VisionRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<RoomCameraRow> findCameraByRoomCode(String normalizedRoomCode) {
        String sql = CAMERA_SELECT_COLUMNS + " WHERE UPPER(r.code) = UPPER(:roomCode)";
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_CODE, normalizedRoomCode),
                (rs, _) -> mapRoomCamera(rs)
        ).stream().findFirst();
    }

    public Optional<RoomCameraRow> findCameraByCode(String cameraCode) {
        String sql = CAMERA_SELECT_COLUMNS + " WHERE rc.camera_code = :cameraCode";
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_CAMERA_CODE, cameraCode),
                (rs, _) -> mapRoomCamera(rs)
        ).stream().findFirst();
    }

    public Optional<RoomCameraRow> findCameraByDeskId(long deskId) {
        String sql = CAMERA_SELECT_COLUMNS + " JOIN desks d ON d.room_id = rc.room_id WHERE d.id = :deskId";
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, _) -> mapRoomCamera(rs)
        ).stream().findFirst();
    }

    public Map<Long, RoomCameraRow> findCamerasByRoomIds(List<Long> roomIds) {
        if (roomIds == null || roomIds.isEmpty()) {
            return Map.of();
        }
        String sql = CAMERA_SELECT_COLUMNS + " WHERE rc.room_id IN (:roomIds)";
        Map<Long, RoomCameraRow> result = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_IDS, roomIds),
                (rs, _) -> {
                    RoomCameraRow row = mapRoomCamera(rs);
                    result.put(row.roomId(), row);
                    return row;
                }
        );
        return result;
    }

    public Map<Long, VisionDeskRow> findDeskStatesByRoomId(long roomId) {
        String sql = DESK_STATE_COLUMNS + " JOIN desks d ON d.id = vds.desk_id WHERE d.room_id = :roomId";
        Map<Long, VisionDeskRow> result = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> {
                    VisionDeskRow row = mapVisionDesk(rs);
                    result.put(row.deskId(), row);
                    return row;
                }
        );
        return result;
    }

    public Map<Long, VisionDeskRow> findDeskStatesByRoomIds(List<Long> roomIds) {
        if (roomIds == null || roomIds.isEmpty()) {
            return Map.of();
        }
        String sql = DESK_STATE_COLUMNS + " JOIN desks d ON d.id = vds.desk_id WHERE d.room_id IN (:roomIds)";
        Map<Long, VisionDeskRow> result = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_IDS, roomIds),
                (rs, _) -> {
                    VisionDeskRow row = mapVisionDesk(rs);
                    result.put(row.deskId(), row);
                    return row;
                }
        );
        return result;
    }

    public Optional<VisionDeskRow> findDeskStateByDeskId(long deskId) {
        String sql = DESK_STATE_COLUMNS + " WHERE vds.desk_id = :deskId";
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, _) -> mapVisionDesk(rs)
        ).stream().findFirst();
    }

    public Map<String, Long> findDeskIdByCodeForRoom(long roomId) {
        String sql = "SELECT id, desk_code FROM desks WHERE room_id = :roomId";
        Map<String, Long> result = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> {
                    result.put(rs.getString("desk_code"), rs.getLong("id"));
                    return null;
                }
        );
        return result;
    }

    public int upsertDeskVisionState(
            long deskId,
            long cameraId,
            boolean monitored,
            VisionDeskStatus visionStatus,
            Double confidence,
            String polygonJson,
            long eventSeq,
            Instant observedAt,
            Instant now
    ) {
        String sql = """
                INSERT INTO vision_desk_states (
                    desk_id, camera_id, monitored, vision_status, confidence, polygon_json,
                    last_event_seq, observed_at, free_since, advisory_flag, updated_at
                ) VALUES (
                    :deskId, :cameraId, :monitored, :visionStatus, :confidence, :polygonJson,
                    :eventSeq, :observedAt,
                    CASE WHEN :visionStatus = 'FREE' THEN :observedAt ELSE NULL END,
                    NULL, :now
                )
                ON CONFLICT (desk_id) DO UPDATE
                SET camera_id = EXCLUDED.camera_id,
                    monitored = EXCLUDED.monitored,
                    vision_status = EXCLUDED.vision_status,
                    confidence = EXCLUDED.confidence,
                    polygon_json = COALESCE(EXCLUDED.polygon_json, vision_desk_states.polygon_json),
                    last_event_seq = EXCLUDED.last_event_seq,
                    observed_at = EXCLUDED.observed_at,
                    free_since = CASE
                        WHEN EXCLUDED.vision_status = 'FREE'
                        THEN COALESCE(vision_desk_states.free_since, EXCLUDED.observed_at)
                        ELSE NULL
                    END,
                    advisory_flag = CASE
                        WHEN EXCLUDED.vision_status = 'FREE' THEN vision_desk_states.advisory_flag
                        ELSE NULL
                    END,
                    updated_at = EXCLUDED.updated_at
                WHERE vision_desk_states.last_event_seq < EXCLUDED.last_event_seq
                  AND (vision_desk_states.observed_at IS NULL
                       OR vision_desk_states.observed_at <= EXCLUDED.observed_at)
                """;
        BigDecimal confidenceDecimal = confidence == null ? null : BigDecimal.valueOf(confidence);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_CAMERA_ID, cameraId)
                .addValue("monitored", monitored)
                .addValue("visionStatus", visionStatus.name())
                .addValue("confidence", confidenceDecimal)
                .addValue("polygonJson", polygonJson)
                .addValue("eventSeq", eventSeq)
                .addValue(PARAM_OBSERVED_AT, JdbcTimeConverters.toOffsetDateTime(observedAt))
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.update(sql, params);
    }

    public int updateCameraFromEvent(
            long cameraId,
            CameraHealthStatus onlineStatus,
            Instant observedAt,
            Instant loopEpochAt,
            Long loopDurationMs,
            Instant now
    ) {
        String sql = """
                UPDATE room_cameras
                SET last_heartbeat_at = CASE
                        WHEN last_heartbeat_at IS NULL OR last_heartbeat_at < :observedAt
                        THEN :observedAt
                        ELSE last_heartbeat_at
                    END,
                    loop_epoch_at = COALESCE(:loopEpochAt, loop_epoch_at),
                    loop_duration_ms = COALESCE(:loopDurationMs, loop_duration_ms),
                    health_status = CASE
                        WHEN enabled = FALSE THEN 'DISABLED'
                        ELSE :healthStatus
                    END,
                    updated_at = :now
                WHERE id = :cameraId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_CAMERA_ID, cameraId)
                .addValue(PARAM_HEALTH_STATUS, onlineStatus.name())
                .addValue(PARAM_OBSERVED_AT, JdbcTimeConverters.toOffsetDateTime(observedAt))
                .addValue(PARAM_LOOP_EPOCH_AT, JdbcTimeConverters.toOffsetDateTime(loopEpochAt))
                .addValue(PARAM_LOOP_DURATION_MS, loopDurationMs)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.update(sql, params);
    }

    public int updateCameraHeartbeat(
            long cameraId,
            CameraHealthStatus targetStatus,
            Instant observedAt,
            Instant loopEpochAt,
            Long loopDurationMs,
            Instant now
    ) {
        String sql = """
                UPDATE room_cameras
                SET last_heartbeat_at = :observedAt,
                    loop_epoch_at = COALESCE(:loopEpochAt, loop_epoch_at),
                    loop_duration_ms = COALESCE(:loopDurationMs, loop_duration_ms),
                    health_status = CASE
                        WHEN enabled = FALSE THEN 'DISABLED'
                        ELSE :healthStatus
                    END,
                    updated_at = :now
                WHERE id = :cameraId
                  AND (last_heartbeat_at IS NULL OR last_heartbeat_at <= :observedAt)
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_CAMERA_ID, cameraId)
                .addValue(PARAM_HEALTH_STATUS, targetStatus.name())
                .addValue(PARAM_OBSERVED_AT, JdbcTimeConverters.toOffsetDateTime(observedAt))
                .addValue(PARAM_LOOP_EPOCH_AT, JdbcTimeConverters.toOffsetDateTime(loopEpochAt))
                .addValue(PARAM_LOOP_DURATION_MS, loopDurationMs)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.update(sql, params);
    }

    public List<SweptCameraRow> sweepStaleCameras(Instant staleCutoff, Instant now) {
        String claimSql = """
                WITH stale AS (
                    SELECT rc.id
                    FROM room_cameras rc
                    WHERE rc.enabled = TRUE
                      AND rc.health_status IN ('ONLINE', 'DEGRADED')
                      AND (rc.last_heartbeat_at IS NULL OR rc.last_heartbeat_at < :staleCutoff)
                    ORDER BY rc.id ASC
                    FOR UPDATE SKIP LOCKED
                )
                UPDATE room_cameras rc
                SET health_status = 'OFFLINE',
                    updated_at = :now
                FROM stale, rooms r
                WHERE rc.id = stale.id
                  AND r.id = rc.room_id
                RETURNING rc.id AS camera_id,
                          r.code AS room_code,
                          rc.camera_code,
                          rc.loop_epoch_at,
                          rc.loop_duration_ms
                """;
        List<SweptCameraRow> swept = jdbcTemplate.query(
                claimSql,
                new MapSqlParameterSource()
                        .addValue("staleCutoff", JdbcTimeConverters.toOffsetDateTime(staleCutoff))
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now)),
                (rs, _) -> new SweptCameraRow(
                        rs.getLong(COL_CAMERA_ID),
                        rs.getString("room_code"),
                        rs.getString("camera_code"),
                        JdbcTimeConverters.toInstant(rs, "loop_epoch_at"),
                        rs.getObject("loop_duration_ms", Long.class)
                )
        );
        if (swept.isEmpty()) {
            return List.of();
        }
        Long[] cameraIds = swept.stream().map(row -> row.cameraId()).toArray(Long[]::new);
        SqlTypeValue cameraIdsValue = (ps, paramIndex, sqlType, typeName) -> {
            Array sqlArray = ps.getConnection().createArrayOf("bigint", cameraIds);
            ps.setArray(paramIndex, sqlArray);
        };
        jdbcTemplate.update(
                """
                UPDATE vision_desk_states
                SET vision_status = CASE WHEN monitored = TRUE THEN 'UNKNOWN' ELSE 'UNMONITORED' END,
                    free_since = NULL,
                    advisory_flag = NULL,
                    updated_at = :now
                WHERE camera_id = ANY(:cameraIds)
                  AND vision_status NOT IN ('UNKNOWN', 'UNMONITORED')
                """,
                new MapSqlParameterSource()
                        .addValue("cameraIds", cameraIdsValue)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
        );
        return swept;
    }

    public int updateCameraEnabled(
            long cameraId,
            boolean enabled,
            CameraHealthStatus healthStatus,
            String actorUsername,
            Instant now
    ) {
        String sql = """
                UPDATE room_cameras
                SET enabled = :enabled,
                    health_status = :healthStatus,
                    updated_by = :updatedBy,
                    updated_at = :now
                WHERE id = :cameraId
                """;
        return jdbcTemplate.update(
                sql,
                new MapSqlParameterSource()
                        .addValue(PARAM_CAMERA_ID, cameraId)
                        .addValue("enabled", enabled)
                        .addValue(PARAM_HEALTH_STATUS, healthStatus.name())
                        .addValue("updatedBy", actorUsername)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
        );
    }

    public void insertAuditEvent(
            long cameraId,
            String roomCode,
            String actorUsername,
            VisionAuditAction action,
            String reason,
            Instant now
    ) {
        String sql = """
                INSERT INTO vision_audit_events (
                    camera_id, room_code, actor_username, action, reason, created_at
                ) VALUES (
                    :cameraId, :roomCode, :actorUsername, :action, :reason, :now
                )
                """;
        jdbcTemplate.update(
                sql,
                new MapSqlParameterSource()
                        .addValue(PARAM_CAMERA_ID, cameraId)
                        .addValue(PARAM_ROOM_CODE, roomCode)
                        .addValue("actorUsername", actorUsername)
                        .addValue("action", action.name())
                        .addValue("reason", reason)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
        );
    }

    public List<VisionAuditEventRow> findAuditEventsByRoomCode(String roomCode) {
        String sql = """
                SELECT id, camera_id, room_code, actor_username, action, reason, created_at
                FROM vision_audit_events
                WHERE UPPER(room_code) = UPPER(:roomCode)
                ORDER BY created_at DESC, id DESC
                LIMIT 50
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_ROOM_CODE, roomCode),
                (rs, _) -> new VisionAuditEventRow(
                        rs.getLong("id"),
                        rs.getLong(COL_CAMERA_ID),
                        rs.getString("room_code"),
                        rs.getString("actor_username"),
                        VisionAuditAction.valueOf(rs.getString("action")),
                        rs.getString("reason"),
                        JdbcTimeConverters.toInstant(rs, "created_at")
                )
        );
    }

    private static RoomCameraRow mapRoomCamera(ResultSet rs) throws SQLException {
        return new RoomCameraRow(
                rs.getLong(COL_CAMERA_ID),
                rs.getLong("room_id"),
                rs.getString("room_code"),
                rs.getBoolean("room_view_only"),
                rs.getString("camera_code"),
                CameraSourceKind.valueOf(rs.getString("source_kind")),
                rs.getBoolean("enabled"),
                rs.getBoolean("blur_enforced"),
                rs.getString("notice_text_vi"),
                rs.getString("notice_text_en"),
                rs.getString("notice_text_ja"),
                rs.getObject("loop_duration_ms", Long.class),
                JdbcTimeConverters.toInstant(rs, "loop_epoch_at"),
                JdbcTimeConverters.toInstant(rs, "last_heartbeat_at"),
                CameraHealthStatus.valueOf(rs.getString("health_status")),
                rs.getString("updated_by"),
                JdbcTimeConverters.toInstant(rs, "updated_at")
        );
    }

    private static VisionDeskRow mapVisionDesk(ResultSet rs) throws SQLException {
        BigDecimal conf = rs.getBigDecimal("confidence");
        return new VisionDeskRow(
                rs.getLong("desk_id"),
                rs.getLong(COL_CAMERA_ID),
                rs.getBoolean("monitored"),
                VisionDeskStatus.valueOf(rs.getString("vision_status")),
                conf == null ? null : conf.doubleValue(),
                rs.getString("polygon_json"),
                rs.getLong("last_event_seq"),
                JdbcTimeConverters.toInstant(rs, "observed_at"),
                JdbcTimeConverters.toInstant(rs, "free_since"),
                rs.getString("advisory_flag"),
                JdbcTimeConverters.toInstant(rs, "updated_at")
        );
    }

    public record RoomCameraRow(
            long cameraId,
            long roomId,
            String roomCode,
            boolean roomViewOnly,
            String cameraCode,
            CameraSourceKind sourceKind,
            boolean enabled,
            boolean blurEnforced,
            String noticeTextVi,
            String noticeTextEn,
            String noticeTextJa,
            Long loopDurationMs,
            Instant loopEpochAt,
            Instant lastHeartbeatAt,
            CameraHealthStatus healthStatus,
            String updatedBy,
            Instant updatedAt
    ) {
        public EffectiveDeskAvailabilityCalculator.CameraRuntimeState toRuntimeState() {
            return new EffectiveDeskAvailabilityCalculator.CameraRuntimeState(
                    enabled,
                    sourceKind,
                    healthStatus,
                    lastHeartbeatAt
            );
        }
    }

    public record VisionDeskRow(
            long deskId,
            long cameraId,
            boolean monitored,
            VisionDeskStatus visionStatus,
            Double confidence,
            String polygonJson,
            long lastEventSeq,
            Instant observedAt,
            Instant freeSince,
            String advisoryFlag,
            Instant updatedAt
    ) {
        public EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot toSnapshot() {
            return new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                    monitored,
                    visionStatus,
                    observedAt,
                    freeSince,
                    advisoryFlag
            );
        }
    }

    public record SweptCameraRow(
            long cameraId,
            String roomCode,
            String cameraCode,
            Instant loopEpochAt,
            Long loopDurationMs
    ) {
    }

    public record VisionAuditEventRow(
            long id,
            long cameraId,
            String roomCode,
            String actorUsername,
            VisionAuditAction action,
            String reason,
            Instant createdAt
    ) {
    }
}
