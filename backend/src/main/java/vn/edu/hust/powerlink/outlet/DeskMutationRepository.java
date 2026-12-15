package vn.edu.hust.powerlink.outlet;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.SqlTypeValue;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;
import vn.edu.hust.powerlink.topology.TopologyQueryRepository;

@Repository
public class DeskMutationRepository {

    private static final String PARAM_DESK_ID = "deskId";
    private static final String PARAM_ROOM_ID = "roomId";
    private static final String PARAM_ROOM_IDS = "roomIds";
    private static final String PARAM_BUILDING_ID = "buildingId";
    private static final String PARAM_FLOOR_NUMBER = "floorNumber";
    private static final String PARAM_STUDENT_CODE = "studentCode";
    private static final String PARAM_PORT_COUNT = "portCount";
    private static final String PARAM_NOW = "now";
    private static final String PARAM_STATUS = "status";
    private static final String PARAM_SESSION_ID = "sessionId";
    private static final String PARAM_ROOM_CODE_KEY = "roomCode";
    private static final String PARAM_VISION_ENABLED = "visionEnabled";
    private static final String PARAM_STALE_CUTOFF = "staleCutoff";
    private static final long DEFAULT_REPORT_TTL_SECONDS = 3600L;

    private static final String COL_ID = "id";
    private static final String COL_DESK_ID = "desk_id";
    private static final String COL_DESK_CODE = "desk_code";
    private static final String COL_ROOM_CODE = "room_code";
    private static final String COL_STUDENT_CODE = "student_code";
    private static final String COL_STATUS = "status";
    private static final String COL_CHECKED_IN_AT = "checked_in_at";
    private static final String COL_AUTO_RESET_AT = "auto_reset_at";
    private static final String COL_LAST_VERIFIED_AT = "last_verified_at";

    private static final String FIND_ROOM_CONTEXT_SQL = """
            SELECT r.id AS room_id,
                   r.code,
                   r.name_vi,
                   r.name_en,
                   r.name_ja,
                   b.code AS building_code,
                   b.powerlink_enabled,
                   r.floor_number,
                   r.room_profile,
                   r.capacity_seats,
                   r.layout_width,
                   r.layout_height,
                   r.noise_level,
                   r.has_near_window,
                   r.is_estimated,
                   r.view_only,
                   r.source_ref,
                   (:visionEnabled = TRUE AND rc.id IS NOT NULL) AS has_camera,
                   b.map_x,
                   b.map_z
            FROM rooms r
            JOIN buildings b ON b.id = r.building_id
            LEFT JOIN room_cameras rc ON rc.room_id = r.id
            WHERE UPPER(r.code) = UPPER(:roomCode)
            """;

    private static final String FIND_FLOOR_ROOM_CONTEXTS_SQL = """
            SELECT r.id AS room_id,
                   r.code,
                   r.name_vi,
                   r.name_en,
                   r.name_ja,
                   b.code AS building_code,
                   b.powerlink_enabled,
                   r.floor_number,
                   r.room_profile,
                   r.capacity_seats,
                   r.layout_width,
                   r.layout_height,
                   r.noise_level,
                   r.has_near_window,
                   r.is_estimated,
                   r.view_only,
                   r.source_ref,
                   (:visionEnabled = TRUE AND rc.id IS NOT NULL) AS has_camera,
                   b.map_x,
                   b.map_z
            FROM rooms r
            JOIN buildings b ON b.id = r.building_id
            LEFT JOIN room_cameras rc ON rc.room_id = r.id
            WHERE r.building_id = :buildingId
              AND r.floor_number = :floorNumber
            ORDER BY r.code ASC
            """;

    private static final String FIND_DESKS_WITH_HOLDERS_BY_ROOM_SQL = """
            SELECT d.id,
                   d.room_id,
                   d.desk_code,
                   d.grid_x,
                   d.grid_y,
                   d.elevation_level,
                   d.zone,
                   d.has_outlet,
                   d.status,
                   d.total_ports,
                   d.free_ports,
                   d.extension_cord_recommended,
                   d.last_verified_at,
                   d.crowd_override_status,
                   holder.student_code AS active_holder_code
            FROM desks d
            LEFT JOIN LATERAL (
                SELECT ds.student_code
                FROM desk_sessions ds
                WHERE ds.desk_id = d.id
                  AND ds.status = 'ACTIVE'
                ORDER BY ds.checked_in_at DESC, ds.id DESC
                LIMIT 1
            ) holder ON TRUE
            WHERE d.room_id = :roomId
            ORDER BY d.desk_code ASC
            """;

    private static final String FIND_DESKS_WITH_HOLDERS_BY_ROOMS_SQL = """
            SELECT d.id,
                   d.room_id,
                   d.desk_code,
                   d.grid_x,
                   d.grid_y,
                   d.elevation_level,
                   d.zone,
                   d.has_outlet,
                   d.status,
                   d.total_ports,
                   d.free_ports,
                   d.extension_cord_recommended,
                   d.last_verified_at,
                   d.crowd_override_status,
                   holder.student_code AS active_holder_code
            FROM desks d
            LEFT JOIN LATERAL (
                SELECT ds.student_code
                FROM desk_sessions ds
                WHERE ds.desk_id = d.id
                  AND ds.status = 'ACTIVE'
                ORDER BY ds.checked_in_at DESC, ds.id DESC
                LIMIT 1
            ) holder ON TRUE
            WHERE d.room_id IN (:roomIds)
            ORDER BY d.room_id ASC, d.desk_code ASC
            """;

    private static final String FIND_PORTS_BY_ROOMS_SQL = """
            SELECT op.id,
                   op.desk_id,
                   op.port_index,
                   op.outlet_type,
                   op.status
            FROM outlet_ports op
            JOIN desks d ON d.id = op.desk_id
            WHERE d.room_id IN (:roomIds)
            ORDER BY op.desk_id ASC, op.port_index ASC
            """;

    private static final String FIND_DESKS_BY_ROOM_SQL = """
            SELECT d.id,
                   d.room_id,
                   d.desk_code,
                   d.grid_x,
                   d.grid_y,
                   d.elevation_level,
                   d.zone,
                   d.has_outlet,
                   d.status,
                   d.total_ports,
                   d.free_ports,
                   d.extension_cord_recommended,
                   d.last_verified_at
            FROM desks d
            WHERE d.room_id = :roomId
            ORDER BY d.desk_code ASC
            """;

    private static final String FIND_DESK_BY_ID_SQL = """
            SELECT d.id,
                   d.room_id,
                   d.desk_code,
                   d.grid_x,
                   d.grid_y,
                   d.elevation_level,
                   d.zone,
                   d.has_outlet,
                   d.status,
                   d.total_ports,
                   d.free_ports,
                   d.extension_cord_recommended,
                   d.last_verified_at
            FROM desks d
            WHERE d.id = :deskId
            """;

    private static final String FIND_PORTS_BY_ROOM_SQL = """
            SELECT op.id,
                   op.desk_id,
                   op.port_index,
                   op.outlet_type,
                   op.status
            FROM outlet_ports op
            JOIN desks d ON d.id = op.desk_id
            WHERE d.room_id = :roomId
            ORDER BY op.desk_id ASC, op.port_index ASC
            """;

    private static final String FIND_PORTS_BY_DESK_SQL = """
            SELECT op.id,
                   op.desk_id,
                   op.port_index,
                   op.outlet_type,
                   op.status
            FROM outlet_ports op
            WHERE op.desk_id = :deskId
            ORDER BY op.port_index ASC
            """;

    private static final String FIND_ACTIVE_HOLDERS_BY_ROOM_SQL = """
            SELECT ds.desk_id,
                   ds.student_code
            FROM desk_sessions ds
            JOIN desks d ON d.id = ds.desk_id
            WHERE d.room_id = :roomId
              AND ds.status = 'ACTIVE'
            ORDER BY ds.checked_in_at DESC, ds.id DESC
            """;

    private static final String FIND_ACTIVE_HOLDER_BY_DESK_SQL = """
            SELECT ds.student_code
            FROM desk_sessions ds
            WHERE ds.desk_id = :deskId
              AND ds.status = 'ACTIVE'
            ORDER BY ds.checked_in_at DESC, ds.id DESC
            LIMIT 1
            """;

    private static final String FIND_NEARBY_AVAILABLE_ROOMS_SQL = """
            WITH target_rooms AS (
                SELECT r2.id
                FROM rooms r2
                WHERE r2.id <> :roomId
                  AND r2.building_id = (SELECT r3.building_id FROM rooms r3 WHERE r3.id = :roomId)
            )
            SELECT r.code,
                   r.name_vi,
                   r.name_en,
                   r.name_ja,
                   b.code AS building_code,
                   b.powerlink_enabled,
                   r.floor_number,
                   r.room_profile,
                   r.capacity_seats,
                   r.layout_width,
                   r.layout_height,
                   r.noise_level,
                   r.has_near_window,
                   r.is_estimated,
                   r.view_only,
                   r.source_ref,
                   (:visionEnabled = TRUE AND rcam.id IS NOT NULL) AS has_camera,
                   b.map_x,
                   b.map_z,
                   COALESCE(ds.total_desks, 0) AS total_desks,
                   COALESCE(ds.free_ports, 0) AS free_ports,
                   COALESCE(ds.total_ports, 0) AS total_ports,
                   COALESCE(ds.available_desks_count, 0) AS available_desks_count,
                   ot.outlet_types
            FROM rooms r
            JOIN buildings b ON b.id = r.building_id
            LEFT JOIN room_cameras rcam ON rcam.room_id = r.id
            JOIN (
                SELECT d.room_id,
                       COUNT(*) AS total_desks,
                       COALESCE(SUM(CASE
                           WHEN d.has_outlet = TRUE
                            AND d.status IN ('AVAILABLE', 'IN_USE')
                            AND NOT (
                                :visionEnabled = TRUE
                                AND COALESCE(rc.enabled, FALSE) = TRUE
                                AND COALESCE(rc.health_status, '') = 'ONLINE'
                                AND COALESCE(rc.last_heartbeat_at >= :staleCutoff, FALSE)
                                AND COALESCE(vds.monitored, FALSE) = TRUE
                                AND COALESCE(vds.vision_status, '') = 'OCCUPIED'
                                AND NOT EXISTS (
                                    SELECT 1 FROM desk_sessions dss
                                    WHERE dss.desk_id = d.id AND dss.status = 'ACTIVE'
                                )
                            )
                           THEN d.free_ports
                           ELSE 0
                       END), 0) AS free_ports,
                       COALESCE(SUM(d.total_ports), 0) AS total_ports,
                       COUNT(*) FILTER (
                           WHERE d.has_outlet = TRUE
                             AND d.status IN ('AVAILABLE', 'IN_USE')
                             AND d.free_ports >= 1
                             AND NOT (
                                 :visionEnabled = TRUE
                                 AND COALESCE(rc.enabled, FALSE) = TRUE
                                 AND COALESCE(rc.health_status, '') = 'ONLINE'
                                 AND COALESCE(rc.last_heartbeat_at >= :staleCutoff, FALSE)
                                 AND COALESCE(vds.monitored, FALSE) = TRUE
                                 AND COALESCE(vds.vision_status, '') = 'OCCUPIED'
                                 AND NOT EXISTS (
                                     SELECT 1 FROM desk_sessions dss
                                     WHERE dss.desk_id = d.id AND dss.status = 'ACTIVE'
                                 )
                             )
                       ) AS available_desks_count
                FROM desks d
                JOIN target_rooms tr ON tr.id = d.room_id
                LEFT JOIN room_cameras rc ON rc.room_id = d.room_id
                LEFT JOIN vision_desk_states vds ON vds.desk_id = d.id
                GROUP BY d.room_id
            ) ds ON ds.room_id = r.id
            LEFT JOIN (
                SELECT d.room_id,
                       ARRAY_AGG(DISTINCT op.outlet_type ORDER BY op.outlet_type) AS outlet_types
                FROM desks d
                JOIN target_rooms tr ON tr.id = d.room_id
                JOIN outlet_ports op ON op.desk_id = d.id
                GROUP BY d.room_id
            ) ot ON ot.room_id = r.id
            WHERE b.powerlink_enabled = TRUE
              AND r.view_only = FALSE
              AND ds.free_ports > 0
            """;

    private static final String BATCH_RELEASE_AND_RESTORE_DESKS_SQL = """
            WITH targets AS (
                SELECT t.desk_id,
                       t.release_limit
                FROM UNNEST(:deskIds, :portCounts) AS t(desk_id, release_limit)
                ORDER BY t.desk_id ASC
            ),
            ranked_ports AS (
                SELECT op.id,
                       op.desk_id,
                       t.release_limit,
                       ROW_NUMBER() OVER (
                           PARTITION BY op.desk_id
                           ORDER BY op.port_index ASC, op.id ASC
                       ) AS rn
                FROM outlet_ports op
                JOIN targets t ON t.desk_id = op.desk_id
                WHERE op.status = 'IN_USE'
            ),
            ports_to_release AS (
                SELECT id, desk_id
                FROM ranked_ports
                WHERE rn <= release_limit
                ORDER BY id ASC
            ),
            released AS (
                UPDATE outlet_ports op
                SET status = 'AVAILABLE'
                FROM ports_to_release ptr
                WHERE op.id = ptr.id
                RETURNING op.desk_id
            ),
            released_counts AS (
                SELECT t.desk_id,
                       COALESCE(COUNT(r.desk_id), 0)::integer AS released_count
                FROM targets t
                LEFT JOIN released r ON r.desk_id = t.desk_id
                GROUP BY t.desk_id
            )
            UPDATE desks d
            SET free_ports = LEAST(d.total_ports, d.free_ports + rc.released_count),
                status = CASE
                    WHEN LEAST(d.total_ports, d.free_ports + rc.released_count) > 0 THEN 'AVAILABLE'
                    ELSE d.status
                END,
                last_verified_at = :now
            FROM released_counts rc
            WHERE d.id = rc.desk_id
            """;

    private static final String ATOMIC_CLAIM_DESK_SQL = """
            UPDATE desks d
            SET free_ports = d.free_ports - :portCount,
                status = CASE WHEN d.free_ports - :portCount = 0 THEN 'IN_USE' ELSE 'AVAILABLE' END,
                last_verified_at = :now
            FROM rooms r
            WHERE d.id = :deskId
              AND r.id = d.room_id
              AND d.has_outlet = TRUE
              AND d.status IN ('AVAILABLE', 'IN_USE')
              AND d.free_ports >= :portCount
            RETURNING d.id, d.desk_code, r.code AS room_code
            """;

    private static final String CLAIM_PORTS_SQL = """
            WITH claimed AS (
                SELECT id
                FROM outlet_ports
                WHERE desk_id = :deskId AND status = 'AVAILABLE'
                ORDER BY port_index ASC, id ASC
                LIMIT :portCount
                FOR UPDATE
            )
            UPDATE outlet_ports op
            SET status = 'IN_USE'
            FROM claimed
            WHERE op.id = claimed.id
            RETURNING op.id
            """;

    private static final String RELEASE_PORTS_SQL = """
            WITH released AS (
                SELECT id
                FROM outlet_ports
                WHERE desk_id = :deskId AND status = 'IN_USE'
                ORDER BY port_index ASC, id ASC
                LIMIT :portCount
                FOR UPDATE
            )
            UPDATE outlet_ports op
            SET status = 'AVAILABLE'
            FROM released
            WHERE op.id = released.id
            RETURNING op.id
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;
    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;

    public DeskMutationRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, new PowerlinkVisionProperties(), Clock.systemUTC());
    }

    @Autowired
    public DeskMutationRepository(
            NamedParameterJdbcTemplate jdbcTemplate,
            PowerlinkVisionProperties visionProperties,
            Clock clock
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public Optional<RoomContext> findRoomContextByCode(String normalizedRoomCode) {
        List<RoomContext> rows = jdbcTemplate.query(
                FIND_ROOM_CONTEXT_SQL,
                new MapSqlParameterSource(PARAM_ROOM_CODE_KEY, normalizedRoomCode)
                        .addValue(PARAM_VISION_ENABLED, visionProperties.enabled()),
                (rs, rowNum) -> mapRoomContext(rs)
        );
        return rows.stream().findFirst();
    }

    public List<RoomContext> findRoomContextsByBuildingAndFloor(long buildingId, int floorNumber) {
        return jdbcTemplate.query(
                FIND_FLOOR_ROOM_CONTEXTS_SQL,
                new MapSqlParameterSource()
                        .addValue(PARAM_BUILDING_ID, buildingId)
                        .addValue(PARAM_FLOOR_NUMBER, floorNumber)
                        .addValue(PARAM_VISION_ENABLED, visionProperties.enabled()),
                (rs, _) -> mapRoomContext(rs)
        );
    }

    public List<DeskWithHolderRow> findDesksWithHoldersByRoomId(long roomId) {
        return jdbcTemplate.query(
                FIND_DESKS_WITH_HOLDERS_BY_ROOM_SQL,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> new DeskWithHolderRow(
                        mapDeskRow(rs),
                        rs.getString("active_holder_code"),
                        rs.getString("crowd_override_status")
                )
        );
    }

    public Map<Long, List<DeskWithHolderRow>> findDesksWithHoldersByRoomIds(List<Long> roomIds) {
        if (roomIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, List<DeskWithHolderRow>> byRoom = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                FIND_DESKS_WITH_HOLDERS_BY_ROOMS_SQL,
                new MapSqlParameterSource(PARAM_ROOM_IDS, roomIds),
                (rs, _) -> {
                    DeskRow desk = mapDeskRow(rs);
                    DeskWithHolderRow row = new DeskWithHolderRow(
                            desk,
                            rs.getString("active_holder_code"),
                            rs.getString("crowd_override_status")
                    );
                    byRoom.computeIfAbsent(desk.roomId(), ignored -> new java.util.ArrayList<>()).add(row);
                    return row;
                }
        );
        return byRoom;
    }

    public Map<Long, List<OutletPortDto>> findPortsByRoomIds(List<Long> roomIds) {
        if (roomIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, List<OutletPortDto>> byDesk = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                FIND_PORTS_BY_ROOMS_SQL,
                new MapSqlParameterSource(PARAM_ROOM_IDS, roomIds),
                (rs, _) -> {
                    long deskId = rs.getLong(COL_DESK_ID);
                    OutletPortDto port = mapPortDto(rs);
                    byDesk.computeIfAbsent(deskId, ignored -> new java.util.ArrayList<>()).add(port);
                    return port;
                }
        );
        return byDesk;
    }

    public List<DeskRow> findDesksByRoomId(long roomId) {
        return jdbcTemplate.query(
                FIND_DESKS_BY_ROOM_SQL,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> mapDeskRow(rs)
        );
    }

    public Optional<DeskRow> findDeskById(long deskId) {
        return jdbcTemplate.query(
                FIND_DESK_BY_ID_SQL,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, _) -> mapDeskRow(rs)
        ).stream().findFirst();
    }

    public Map<Long, List<OutletPortDto>> findPortsByRoomId(long roomId) {
        Map<Long, List<OutletPortDto>> byDesk = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                FIND_PORTS_BY_ROOM_SQL,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> {
                    long deskId = rs.getLong(COL_DESK_ID);
                    OutletPortDto port = mapPortDto(rs);
                    byDesk.computeIfAbsent(deskId, ignored -> new java.util.ArrayList<>()).add(port);
                    return port;
                }
        );
        return byDesk;
    }

    public List<OutletPortDto> findPortsByDeskId(long deskId) {
        return jdbcTemplate.query(
                FIND_PORTS_BY_DESK_SQL,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, _) -> mapPortDto(rs)
        );
    }

    public Map<Long, String> findActiveHoldersByRoomId(long roomId) {
        Map<Long, String> holders = new ConcurrentHashMap<>();
        jdbcTemplate.query(
                FIND_ACTIVE_HOLDERS_BY_ROOM_SQL,
                new MapSqlParameterSource(PARAM_ROOM_ID, roomId),
                (rs, _) -> {
                    holders.putIfAbsent(rs.getLong(COL_DESK_ID), rs.getString(COL_STUDENT_CODE));
                    return null;
                }
        );
        return holders;
    }

    public Optional<String> findActiveHolderByDeskId(long deskId) {
        return jdbcTemplate.query(
                FIND_ACTIVE_HOLDER_BY_DESK_SQL,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, rowNum) -> rs.getString(COL_STUDENT_CODE)
        ).stream().findFirst();
    }

    public List<NearbyRoomCandidate> findNearbyAvailableRooms(long excludedRoomId) {
        Instant staleCutoff = Instant.now(clock).minusSeconds(visionProperties.heartbeatStaleSeconds());
        MapSqlParameterSource params = new MapSqlParameterSource(PARAM_ROOM_ID, excludedRoomId)
                .addValue(PARAM_VISION_ENABLED, visionProperties.enabled())
                .addValue(PARAM_STALE_CUTOFF, JdbcTimeConverters.toOffsetDateTime(staleCutoff));
        return jdbcTemplate.query(
                FIND_NEARBY_AVAILABLE_ROOMS_SQL,
                params,
                (rs, rowNum) -> {
                    int availableDesks = rs.getInt("available_desks_count");
                    boolean viewOnly = rs.getBoolean("view_only") || !rs.getBoolean("powerlink_enabled");
                    return new NearbyRoomCandidate(
                            new RoomSummaryResponse(
                                    rs.getString("code"),
                                    rs.getString("name_vi"),
                                    rs.getString("name_en"),
                                    rs.getString("name_ja"),
                                    rs.getString("building_code"),
                                    rs.getInt("floor_number"),
                                    rs.getString("room_profile"),
                                    rs.getObject("capacity_seats", Integer.class),
                                    rs.getDouble("layout_width"),
                                    rs.getDouble("layout_height"),
                                    rs.getString("noise_level"),
                                    rs.getBoolean("has_near_window"),
                                    rs.getInt("free_ports"),
                                    rs.getInt("total_ports"),
                                    availableDesks,
                                    rs.getInt("total_desks"),
                                    availableDesks,
                                    TopologyQueryRepository.mapOutletTypes(rs),
                                    rs.getBoolean("is_estimated"),
                                    viewOnly,
                                    rs.getString("source_ref"),
                                    rs.getBoolean("has_camera")
                            ),
                            rs.getDouble("map_x"),
                            rs.getDouble("map_z")
                    );
                }
        );
    }

    public boolean hasActiveSession(String studentCode) {
        Boolean exists = jdbcTemplate.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM desk_sessions WHERE student_code = :studentCode AND status = 'ACTIVE')",
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    public Optional<DeskClaimResult> atomicClaimPortsOnDesk(long deskId, int portCount, Instant now) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_PORT_COUNT, portCount)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.query(
                ATOMIC_CLAIM_DESK_SQL,
                params,
                (rs, _) -> new DeskClaimResult(
                        rs.getLong(COL_ID),
                        rs.getString(COL_DESK_CODE),
                        rs.getString(COL_ROOM_CODE)
                )
        ).stream().findFirst();
    }

    public List<Long> claimAvailableOutletPorts(long deskId, int portCount) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_PORT_COUNT, portCount);
        return jdbcTemplate.queryForList(CLAIM_PORTS_SQL, params, Long.class);
    }

    public long insertActiveSession(
            long deskId,
            String studentCode,
            long shiftId,
            int portCount,
            Instant checkedInAt,
            Instant autoResetAt
    ) {
        String sql = """
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES (:deskId, :studentCode, :shiftId, :portCount, 'ACTIVE', :checkedInAt, :autoResetAt)
                RETURNING id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STUDENT_CODE, studentCode)
                .addValue("shiftId", shiftId)
                .addValue(PARAM_PORT_COUNT, portCount)
                .addValue("checkedInAt", JdbcTimeConverters.toOffsetDateTime(checkedInAt))
                .addValue("autoResetAt", JdbcTimeConverters.toOffsetDateTime(autoResetAt));
        Long id = jdbcTemplate.queryForObject(sql, params, Long.class);
        if (id == null) {
            throw new IllegalStateException("Inserted desk_sessions row returned null id.");
        }
        return id;
    }

    public Optional<DeskLockState> lockDeskForUpdate(long deskId) {
        String sql = """
                SELECT d.id,
                       r.code AS room_code,
                       d.desk_code,
                       d.has_outlet,
                       d.status,
                       d.total_ports,
                       d.free_ports,
                       d.crowd_override_status
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE d.id = :deskId
                FOR UPDATE OF d
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId),
                (rs, rowNum) -> new DeskLockState(
                        rs.getLong(COL_ID),
                        rs.getString(COL_ROOM_CODE),
                        rs.getString(COL_DESK_CODE),
                        rs.getBoolean("has_outlet"),
                        DeskStatus.valueOf(rs.getString(COL_STATUS)),
                        rs.getInt("total_ports"),
                        rs.getInt("free_ports"),
                        rs.getString("crowd_override_status")
                )
        ).stream().findFirst();
    }

    public Optional<LockedSession> findSessionForLeaveById(long sessionId, long deskId) {
        String sql = """
                SELECT id, desk_id, student_code, port_count, status, checked_in_at, auto_reset_at
                FROM desk_sessions
                WHERE id = :sessionId AND desk_id = :deskId
                FOR UPDATE
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_SESSION_ID, sessionId)
                .addValue(PARAM_DESK_ID, deskId);
        return jdbcTemplate.query(sql, params, (rs, _) -> mapLockedSession(rs)).stream().findFirst();
    }

    public Optional<LockedSession> findActiveSessionForLeave(long deskId, String studentCode) {
        String sql = """
                SELECT id, desk_id, student_code, port_count, status, checked_in_at, auto_reset_at
                FROM desk_sessions
                WHERE desk_id = :deskId
                  AND student_code = :studentCode
                  AND status = 'ACTIVE'
                ORDER BY id ASC
                LIMIT 1
                FOR UPDATE
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STUDENT_CODE, studentCode);
        return jdbcTemplate.query(sql, params, (rs, _) -> mapLockedSession(rs)).stream().findFirst();
    }

    public int markSessionLeft(long sessionId, Instant now) {
        String sql = """
                UPDATE desk_sessions
                SET status = 'LEFT',
                    ended_at = :now
                WHERE id = :sessionId
                  AND status = 'ACTIVE'
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_SESSION_ID, sessionId)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.update(sql, params);
    }

    public List<Long> releaseInUseOutletPorts(long deskId, int portCount) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_PORT_COUNT, portCount);
        return jdbcTemplate.queryForList(RELEASE_PORTS_SQL, params, Long.class);
    }

    public void restoreDeskPorts(long deskId, int releasedCount, Instant now) {
        String sql = """
                UPDATE desks
                SET free_ports = LEAST(total_ports, free_ports + :releasedCount),
                    status = CASE
                        WHEN LEAST(total_ports, free_ports + :releasedCount) > 0 THEN 'AVAILABLE'
                        ELSE status
                    END,
                    last_verified_at = :now
                WHERE id = :deskId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue("releasedCount", releasedCount)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(sql, params);
    }

    public void batchReleaseAndRestoreDesks(List<DeskPortResetTarget> targets, Instant now) {
        if (targets.isEmpty()) {
            return;
        }
        Long[] deskIds = new Long[targets.size()];
        Integer[] portCounts = new Integer[targets.size()];
        for (int i = 0; i < targets.size(); i++) {
            DeskPortResetTarget target = targets.get(i);
            deskIds[i] = target.deskId();
            portCounts[i] = target.portCount();
        }
        SqlTypeValue deskIdsValue = (ps, paramIndex, sqlType, typeName) -> {
            Array sqlArray = ps.getConnection().createArrayOf("bigint", deskIds);
            ps.setArray(paramIndex, sqlArray);
        };
        SqlTypeValue portCountsValue = (ps, paramIndex, sqlType, typeName) -> {
            Array sqlArray = ps.getConnection().createArrayOf("integer", portCounts);
            ps.setArray(paramIndex, sqlArray);
        };
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("deskIds", deskIdsValue)
                .addValue("portCounts", portCountsValue)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(BATCH_RELEASE_AND_RESTORE_DESKS_SQL, params);
    }

    public void applyReportState(long deskId, ReportableDeskStatus targetStatus, Instant now) {
        String deskSql = switch (targetStatus) {
            case AVAILABLE -> """
                    UPDATE desks
                    SET status = 'AVAILABLE',
                        free_ports = total_ports,
                        crowd_override_status = NULL,
                        crowd_override_expires_at = NULL,
                        last_verified_at = :now
                    WHERE id = :deskId
                    """;
            case IN_USE -> """
                    UPDATE desks
                    SET status = 'IN_USE',
                        free_ports = 0,
                        crowd_override_status = NULL,
                        crowd_override_expires_at = NULL,
                        last_verified_at = :now
                    WHERE id = :deskId
                    """;
            case MAINTENANCE -> """
                    UPDATE desks
                    SET status = 'MAINTENANCE',
                        free_ports = 0,
                        crowd_override_status = NULL,
                        crowd_override_expires_at = NULL,
                        last_verified_at = :now
                    WHERE id = :deskId
                    """;
        };
        MapSqlParameterSource deskParams = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(deskSql, deskParams);

        MapSqlParameterSource portParams = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STATUS, targetStatus.name());
        jdbcTemplate.update("UPDATE outlet_ports SET status = :status WHERE desk_id = :deskId", portParams);

        if (targetStatus == ReportableDeskStatus.MAINTENANCE || targetStatus == ReportableDeskStatus.AVAILABLE) {
            jdbcTemplate.update(
                    """
                    UPDATE desk_sessions
                    SET status = 'AUTO_RESET',
                        ended_at = :now
                    WHERE desk_id = :deskId
                      AND status = 'ACTIVE'
                    """,
                    deskParams
            );
        }
    }

    public boolean hasOpenReportByDeskAndStudent(long deskId, String studentCode) {
        Boolean exists = jdbcTemplate.queryForObject(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM desk_reports
                    WHERE desk_id = :deskId
                      AND student_code = :studentCode
                      AND status = 'OPEN'
                      AND consensus_active = TRUE
                )
                """,
                new MapSqlParameterSource()
                        .addValue(PARAM_DESK_ID, deskId)
                        .addValue(PARAM_STUDENT_CODE, studentCode),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    public int countRecentDistinctOpenReporters(long deskId, ReportableDeskStatus reportedStatus, Instant since) {
        return countRecentDistinctOpenReporters(deskId, reportedStatus, since, null);
    }

    public int countRecentDistinctOpenReporters(
            long deskId,
            ReportableDeskStatus reportedStatus,
            Instant since,
            Instant now
    ) {
        String sql = now == null
                ? """
                  SELECT COUNT(DISTINCT student_code)::INT
                  FROM desk_reports
                  WHERE desk_id = :deskId
                    AND reported_status = :status
                    AND status = 'OPEN'
                    AND consensus_active = TRUE
                    AND created_at >= :since
                  """
                : """
                  SELECT COUNT(DISTINCT student_code)::INT
                  FROM desk_reports
                  WHERE desk_id = :deskId
                    AND reported_status = :status
                    AND status = 'OPEN'
                    AND consensus_active = TRUE
                    AND created_at >= :since
                    AND (
                        (expires_at IS NOT NULL AND expires_at > :now)
                        OR (expires_at IS NULL AND created_at > :since)
                    )
                  """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STATUS, reportedStatus.name())
                .addValue("since", JdbcTimeConverters.toOffsetDateTime(since));
        if (now != null) {
            params.addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        }
        Integer count = jdbcTemplate.queryForObject(sql, params, Integer.class);
        return count != null ? count : 0;
    }

    public int expireStaleOpenReportsForDeskAndStudent(
            long deskId,
            String studentCode,
            Instant now,
            Instant cutoff
    ) {
        return jdbcTemplate.update(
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
                        ELSE 'system_ttl'
                    END,
                    resolution_note = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN resolution_note
                        ELSE 'Expired after report window'
                    END
                WHERE desk_id = :deskId
                  AND student_code = :studentCode
                  AND status = 'OPEN'
                  AND consensus_active = TRUE
                  AND ((expires_at IS NOT NULL AND expires_at <= :now)
                       OR (expires_at IS NULL AND created_at <= :cutoff))
                """,
                new MapSqlParameterSource()
                        .addValue(PARAM_DESK_ID, deskId)
                        .addValue(PARAM_STUDENT_CODE, studentCode)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                        .addValue("cutoff", JdbcTimeConverters.toOffsetDateTime(cutoff))
        );
    }

    public Optional<OpenReportRow> findOpenReportByDeskAndStudent(long deskId, String studentCode) {
        return jdbcTemplate.query(
                """
                SELECT id, reported_status
                FROM desk_reports
                WHERE desk_id = :deskId
                  AND student_code = :studentCode
                  AND status = 'OPEN'
                  AND consensus_active = TRUE
                LIMIT 1
                """,
                new MapSqlParameterSource()
                        .addValue(PARAM_DESK_ID, deskId)
                        .addValue(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> new OpenReportRow(
                        rs.getLong(COL_ID),
                        ReportableDeskStatus.valueOf(rs.getString("reported_status"))
                )
        ).stream().findFirst();
    }

    public int supersedeOpenReport(long reportId, Instant now) {
        return jdbcTemplate.update(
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
                        ELSE 'student_supersede'
                    END,
                    resolution_note = CASE
                        WHEN reported_status = 'MAINTENANCE' THEN resolution_note
                        ELSE 'Superseded by updated report from same student'
                    END
                WHERE id = :reportId
                  AND status = 'OPEN'
                  AND consensus_active = TRUE
                """,
                new MapSqlParameterSource()
                        .addValue("reportId", reportId)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
        );
    }

    public void applyCrowdOverrideState(
            long deskId,
            ReportableDeskStatus targetStatus,
            Instant now,
            Instant expiresAt
    ) {
        String deskSql = switch (targetStatus) {
            case IN_USE -> """
                    UPDATE desks
                    SET status = 'IN_USE',
                        free_ports = 0,
                        crowd_override_status = 'IN_USE',
                        crowd_override_expires_at = :expiresAt,
                        last_verified_at = :now
                    WHERE id = :deskId
                    """;
            case MAINTENANCE -> """
                    UPDATE desks
                    SET status = 'MAINTENANCE',
                        free_ports = 0,
                        crowd_override_status = 'MAINTENANCE',
                        crowd_override_expires_at = :expiresAt,
                        last_verified_at = :now
                    WHERE id = :deskId
                    """;
            case AVAILABLE -> throw new IllegalArgumentException("Crowd override does not support AVAILABLE");
        };
        MapSqlParameterSource deskParams = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                .addValue("expiresAt", JdbcTimeConverters.toOffsetDateTime(expiresAt));
        jdbcTemplate.update(deskSql, deskParams);

        MapSqlParameterSource portParams = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STATUS, targetStatus.name());
        jdbcTemplate.update("UPDATE outlet_ports SET status = :status WHERE desk_id = :deskId", portParams);
    }

    public void clearCrowdOverrideToAvailable(long deskId, Instant now) {
        MapSqlParameterSource deskParams = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(
                """
                UPDATE desks
                SET status = 'AVAILABLE',
                    free_ports = total_ports,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL,
                    last_verified_at = :now
                WHERE id = :deskId
                  AND has_outlet = TRUE
                """,
                deskParams
        );
        jdbcTemplate.update(
                "UPDATE outlet_ports SET status = 'AVAILABLE' WHERE desk_id = :deskId",
                new MapSqlParameterSource(PARAM_DESK_ID, deskId)
        );
    }

    public void clearCrowdOverrideMetadata(long deskId) {
        jdbcTemplate.update(
                """
                UPDATE desks
                SET crowd_override_status = NULL,
                    crowd_override_expires_at = NULL
                WHERE id = :deskId
                """,
                new MapSqlParameterSource(PARAM_DESK_ID, deskId)
        );
    }

    public void ensureCrowdOverrideExpiry(long deskId, Instant now, Instant fallbackExpiry) {
        jdbcTemplate.update(
                """
                UPDATE desks
                SET crowd_override_expires_at = CASE
                        WHEN crowd_override_expires_at IS NULL OR crowd_override_expires_at <= :now
                        THEN :fallbackExpiry
                        ELSE crowd_override_expires_at
                    END
                WHERE id = :deskId
                  AND crowd_override_status IS NOT NULL
                """,
                new MapSqlParameterSource()
                        .addValue(PARAM_DESK_ID, deskId)
                        .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                        .addValue("fallbackExpiry", JdbcTimeConverters.toOffsetDateTime(fallbackExpiry))
        );
    }

    public void touchDeskLastVerifiedAt(long deskId, Instant now) {
        String sql = """
                UPDATE desks
                SET last_verified_at = :now
                WHERE id = :deskId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(sql, params);
    }

    public void insertDeskReport(
            long deskId,
            String studentCode,
            ReportableDeskStatus reportedStatus,
            String note,
            Instant createdAt
    ) {
        insertDeskReport(
                deskId,
                studentCode,
                reportedStatus,
                note,
                createdAt,
                createdAt.plusSeconds(DEFAULT_REPORT_TTL_SECONDS)
        );
    }

    public void insertDeskReport(
            long deskId,
            String studentCode,
            ReportableDeskStatus reportedStatus,
            String note,
            Instant createdAt,
            Instant expiresAt
    ) {
        String sql = """
                INSERT INTO desk_reports (desk_id, student_code, reported_status, note, created_at, expires_at)
                VALUES (:deskId, :studentCode, :status, :note, :createdAt, :expiresAt)
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_DESK_ID, deskId)
                .addValue(PARAM_STUDENT_CODE, studentCode)
                .addValue(PARAM_STATUS, reportedStatus.name())
                .addValue("note", note)
                .addValue("createdAt", JdbcTimeConverters.toOffsetDateTime(createdAt))
                .addValue("expiresAt", JdbcTimeConverters.toOffsetDateTime(expiresAt));
        jdbcTemplate.update(sql, params);
    }

    public Optional<DeskSessionResponse> findActiveSessionByStudentCode(String studentCode) {
        String sql = """
                SELECT ds.id AS session_id,
                       ds.desk_id,
                       d.desk_code,
                       r.code AS room_code,
                       ds.status,
                       ds.checked_in_at,
                       ds.auto_reset_at
                FROM desk_sessions ds
                JOIN desks d ON d.id = ds.desk_id
                JOIN rooms r ON r.id = d.room_id
                WHERE ds.student_code = :studentCode
                  AND ds.status = 'ACTIVE'
                ORDER BY ds.id DESC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, rowNum) -> new DeskSessionResponse(
                        rs.getLong("session_id"),
                        rs.getLong(COL_DESK_ID),
                        rs.getString(COL_DESK_CODE),
                        rs.getString(COL_ROOM_CODE),
                        DeskSessionStatus.valueOf(rs.getString(COL_STATUS)),
                        JdbcTimeConverters.toInstant(rs, COL_CHECKED_IN_AT),
                        JdbcTimeConverters.toInstant(rs, COL_AUTO_RESET_AT),
                        null
                )
        ).stream().findFirst();
    }

    private static RoomContext mapRoomContext(ResultSet rs) throws SQLException {
        boolean viewOnly = rs.getBoolean("view_only") || !rs.getBoolean("powerlink_enabled");
        return new RoomContext(
                rs.getLong("room_id"),
                new RoomDetailDto(
                        rs.getString("code"),
                        rs.getString("name_vi"),
                        rs.getString("name_en"),
                        rs.getString("name_ja"),
                        rs.getString("building_code"),
                        rs.getInt("floor_number"),
                        rs.getString("room_profile"),
                        rs.getObject("capacity_seats", Integer.class),
                        rs.getDouble("layout_width"),
                        rs.getDouble("layout_height"),
                        rs.getString("noise_level"),
                        rs.getBoolean("has_near_window"),
                        rs.getBoolean("is_estimated"),
                        viewOnly,
                        rs.getString("source_ref"),
                        rs.getBoolean("has_camera")
                ),
                rs.getDouble("map_x"),
                rs.getDouble("map_z")
        );
    }

    private DeskRow mapDeskRow(ResultSet rs) throws SQLException {
        return new DeskRow(
                rs.getLong(COL_ID),
                rs.getLong("room_id"),
                rs.getString(COL_DESK_CODE),
                rs.getDouble("grid_x"),
                rs.getDouble("grid_y"),
                rs.getDouble("elevation_level"),
                DeskZone.valueOf(rs.getString("zone")),
                rs.getBoolean("has_outlet"),
                DeskStatus.valueOf(rs.getString(COL_STATUS)),
                rs.getInt("total_ports"),
                rs.getInt("free_ports"),
                rs.getBoolean("extension_cord_recommended"),
                JdbcTimeConverters.toInstant(rs, COL_LAST_VERIFIED_AT)
        );
    }

    private OutletPortDto mapPortDto(ResultSet rs) throws SQLException {
        return new OutletPortDto(
                rs.getLong(COL_ID),
                rs.getInt("port_index"),
                OutletType.valueOf(rs.getString("outlet_type")),
                PortStatus.valueOf(rs.getString(COL_STATUS))
        );
    }

    private LockedSession mapLockedSession(ResultSet rs) throws SQLException {
        return new LockedSession(
                rs.getLong(COL_ID),
                rs.getLong(COL_DESK_ID),
                rs.getString(COL_STUDENT_CODE),
                rs.getInt("port_count"),
                DeskSessionStatus.valueOf(rs.getString(COL_STATUS)),
                JdbcTimeConverters.toInstant(rs, COL_CHECKED_IN_AT),
                JdbcTimeConverters.toInstant(rs, COL_AUTO_RESET_AT)
        );
    }

    public record RoomContext(
            long roomId,
            RoomDetailDto detail,
            double mapX,
            double mapZ
    ) {
    }

    public record DeskWithHolderRow(
            DeskRow desk,
            String activeHolderCode,
            String crowdOverrideStatus
    ) {
        public DeskWithHolderRow(DeskRow desk, String activeHolderCode) {
            this(desk, activeHolderCode, null);
        }
    }

    public record DeskRow(
            long id,
            long roomId,
            String deskCode,
            double gridX,
            double gridY,
            double elevationLevel,
            DeskZone zone,
            boolean hasOutlet,
            DeskStatus status,
            int totalPorts,
            int freePorts,
            boolean extensionCordRecommended,
            Instant lastVerifiedAt
    ) {
    }

    public record NearbyRoomCandidate(
            RoomSummaryResponse summary,
            double mapX,
            double mapZ
    ) {
    }

    public record DeskClaimResult(
            long deskId,
            String deskCode,
            String roomCode
    ) {
    }

    public record DeskLockState(
            long deskId,
            String roomCode,
            String deskCode,
            boolean hasOutlet,
            DeskStatus status,
            int totalPorts,
            int freePorts,
            String crowdOverrideStatus
    ) {
        public DeskLockState(
                long deskId,
                String roomCode,
                String deskCode,
                boolean hasOutlet,
                DeskStatus status,
                int totalPorts,
                int freePorts
        ) {
            this(deskId, roomCode, deskCode, hasOutlet, status, totalPorts, freePorts, null);
        }
    }

    public record DeskPortResetTarget(long deskId, int portCount) {
    }

    public record LockedSession(
            long sessionId,
            long deskId,
            String studentCode,
            int portCount,
            DeskSessionStatus status,
            Instant checkedInAt,
            Instant autoResetAt
    ) {
    }

    public record OpenReportRow(long id, ReportableDeskStatus reportedStatus) {
    }
}
