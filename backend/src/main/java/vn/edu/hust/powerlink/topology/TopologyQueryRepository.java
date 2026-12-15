package vn.edu.hust.powerlink.topology;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;

@Repository
public class TopologyQueryRepository {

    private static final String PARAM_BUILDING_ID = "buildingId";
    private static final String PARAM_FLOOR_NUMBER = "floorNumber";
    private static final String PARAM_QUERY_PATTERN = "queryPattern";
    private static final String PARAM_VISION_ENABLED = "visionEnabled";
    private static final String PARAM_STALE_CUTOFF = "staleCutoff";
    private static final String COL_BUILDING_CODE = "building_code";
    private static final String COL_FLOOR_NUMBER = "floor_number";
    private static final String COL_LABEL_VI = "label_vi";
    private static final String COL_LABEL_EN = "label_en";
    private static final String COL_LABEL_JA = "label_ja";
    private static final String COL_HAS_VERIFIED_ROOMS = "has_verified_rooms";

    private static final String BUILDING_SUMMARY_SQL = """
            SELECT b.code,
                   b.name_vi,
                   b.name_en,
                   b.name_ja,
                   b.zone,
                   b.powerlink_enabled,
                   b.floor_count AS floors,
                   b.map_x,
                   b.map_z,
                   b.footprint_w,
                   b.footprint_d,
                   b.height,
                   b.silhouette_type,
                   b.architectural_cues,
                   COALESCE(desk_stats.total_desks, 0) AS total_desks,
                   COALESCE(desk_stats.available_ports_count, 0) AS available_ports_count,
                   COALESCE(counter_stats.nearby_counters_count, 0) AS nearby_counters_count
            FROM buildings b
            LEFT JOIN (
                SELECT r.building_id,
                       COUNT(d.id) AS total_desks,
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
                       END), 0) AS available_ports_count
                FROM rooms r
                JOIN desks d ON d.room_id = r.id
                LEFT JOIN room_cameras rc ON rc.room_id = r.id
                LEFT JOIN vision_desk_states vds ON vds.desk_id = d.id
                GROUP BY r.building_id
            ) desk_stats ON desk_stats.building_id = b.id
            LEFT JOIN (
                SELECT lc.building_id,
                       COUNT(*) AS nearby_counters_count
                FROM lending_counters lc
                GROUP BY lc.building_id
            ) counter_stats ON counter_stats.building_id = b.id
            ORDER BY b.powerlink_enabled DESC, b.id ASC
            """;

    private static final String ALL_FLOOR_SUMMARIES_SQL = """
            SELECT b.code AS building_code,
                   bf.floor_number,
                   bf.function_code,
                   bf.label_vi,
                   bf.label_en,
                   bf.label_ja,
                   bf.has_verified_rooms,
                   bf.verification_note_vi,
                   bf.verification_note_en,
                   bf.verification_note_ja
            FROM building_floors bf
            JOIN buildings b ON b.id = bf.building_id
            ORDER BY bf.building_id ASC, bf.floor_number ASC
            """;

    private static final String SINGLE_FLOOR_SUMMARY_SQL = """
            SELECT bf.floor_number,
                   bf.function_code,
                   bf.label_vi,
                   bf.label_en,
                   bf.label_ja,
                   bf.has_verified_rooms,
                   bf.verification_note_vi,
                   bf.verification_note_en,
                   bf.verification_note_ja
            FROM building_floors bf
            WHERE bf.building_id = :buildingId
              AND bf.floor_number = :floorNumber
            """;

    private final JdbcClient jdbcClient;
    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;

    public TopologyQueryRepository(JdbcClient jdbcClient) {
        this(jdbcClient, new PowerlinkVisionProperties(), Clock.systemUTC());
    }

    @Autowired
    public TopologyQueryRepository(
            JdbcClient jdbcClient,
            PowerlinkVisionProperties visionProperties,
            Clock clock
    ) {
        this.jdbcClient = jdbcClient;
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public List<BuildingSummaryResponse> findBuildingSummaries() {
        Map<String, List<BuildingFloorSummaryDto>> floorsByBuilding = new ConcurrentHashMap<>();
        jdbcClient.sql(ALL_FLOOR_SUMMARIES_SQL)
                .query((rs, _) -> {
                    String buildingCode = rs.getString(COL_BUILDING_CODE);
                    BuildingFloorSummaryDto dto = mapFloorSummary(rs);
                    floorsByBuilding.computeIfAbsent(buildingCode, _ -> new ArrayList<>()).add(dto);
                    return dto;
                })
                .list();

        Instant staleCutoff = Instant.now(clock).minusSeconds(visionProperties.heartbeatStaleSeconds());
        return jdbcClient.sql(BUILDING_SUMMARY_SQL)
                .param(PARAM_VISION_ENABLED, visionProperties.enabled())
                .param(PARAM_STALE_CUTOFF, JdbcTimeConverters.toOffsetDateTime(staleCutoff))
                .query((rs, _) -> mapBuildingSummary(rs, floorsByBuilding))
                .list();
    }

    public Optional<BuildingFloorSummaryDto> findBuildingFloorSummary(long buildingId, int floorNumber) {
        return jdbcClient.sql(SINGLE_FLOOR_SUMMARY_SQL)
                .param(PARAM_BUILDING_ID, buildingId)
                .param(PARAM_FLOOR_NUMBER, floorNumber)
                .query((rs, _) -> mapFloorSummary(rs))
                .optional();
    }

    public List<RoomSummaryResponse> findRoomSummaries(
            Long buildingId,
            int deskMinPorts,
            boolean filterAvailable,
            OutletType outletType,
            String queryPattern
    ) {
        StringBuilder cteFilter = new StringBuilder();
        Map<String, Object> params = new ConcurrentHashMap<>();
        Instant staleCutoff = Instant.now(clock).minusSeconds(visionProperties.heartbeatStaleSeconds());
        params.put("deskMinPorts", deskMinPorts);
        params.put(PARAM_VISION_ENABLED, visionProperties.enabled());
        params.put(PARAM_STALE_CUTOFF, JdbcTimeConverters.toOffsetDateTime(staleCutoff));

        if (filterAvailable) {
            cteFilter.append(" AND b.powerlink_enabled = TRUE AND r.view_only = FALSE");
        }
        if (buildingId != null) {
            cteFilter.append(" AND r.building_id = :buildingId");
            params.put(PARAM_BUILDING_ID, buildingId);
        }
        if (queryPattern != null && !queryPattern.isBlank()) {
            cteFilter.append(" AND UPPER(r.code) LIKE :queryPattern ESCAPE '\\'");
            params.put(PARAM_QUERY_PATTERN, queryPattern);
        }

        // Share one scoped_rooms CTE across desk, outlet-type, and outer scans to avoid 3x rooms/buildings joins.
        StringBuilder sql = new StringBuilder("""
                WITH scoped_rooms AS (
                    SELECT r.id,
                           r.code,
                           r.name_vi,
                           r.name_en,
                           r.name_ja,
                           b.id AS building_id,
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
                           r.source_ref
                    FROM rooms r
                    JOIN buildings b ON b.id = r.building_id
                    WHERE 1 = 1
                """);
        sql.append(cteFilter);
        sql.append("""
                ),
                ds AS (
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
                                 AND d.free_ports >= :deskMinPorts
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
                    JOIN scoped_rooms sr ON sr.id = d.room_id
                    LEFT JOIN room_cameras rc ON rc.room_id = d.room_id
                    LEFT JOIN vision_desk_states vds ON vds.desk_id = d.id
                    GROUP BY d.room_id
                ),
                ot AS (
                    SELECT d.room_id,
                           ARRAY_AGG(DISTINCT op.outlet_type ORDER BY op.outlet_type) AS outlet_types
                    FROM desks d
                    JOIN scoped_rooms sr ON sr.id = d.room_id
                    JOIN outlet_ports op ON op.desk_id = d.id
                    GROUP BY d.room_id
                )
                SELECT sr.code,
                       sr.name_vi,
                       sr.name_en,
                       sr.name_ja,
                       sr.building_code,
                       sr.powerlink_enabled,
                       sr.floor_number,
                       sr.room_profile,
                       sr.capacity_seats,
                       sr.layout_width,
                       sr.layout_height,
                       sr.noise_level,
                       sr.has_near_window,
                       sr.is_estimated,
                       sr.view_only,
                       sr.source_ref,
                       (:visionEnabled = TRUE AND rcam.id IS NOT NULL) AS has_camera,
                       COALESCE(ds.total_desks, 0) AS total_desks,
                       COALESCE(ds.free_ports, 0) AS free_ports,
                       COALESCE(ds.total_ports, 0) AS total_ports,
                       COALESCE(ds.available_desks_count, 0) AS available_desks_count,
                       ot.outlet_types
                FROM scoped_rooms sr
                LEFT JOIN room_cameras rcam ON rcam.room_id = sr.id
                LEFT JOIN ds ON ds.room_id = sr.id
                LEFT JOIN ot ON ot.room_id = sr.id
                WHERE 1 = 1
                """);

        if (outletType != null) {
            sql.append("""
                     AND EXISTS (
                         SELECT 1
                         FROM desks d2
                         LEFT JOIN room_cameras rc2 ON rc2.room_id = d2.room_id
                         LEFT JOIN vision_desk_states vds2 ON vds2.desk_id = d2.id
                         WHERE d2.room_id = sr.id
                           AND d2.has_outlet = TRUE
                           AND d2.status IN ('AVAILABLE', 'IN_USE')
                           AND d2.free_ports >= :deskMinPorts
                           AND NOT (
                               :visionEnabled = TRUE
                               AND COALESCE(rc2.enabled, FALSE) = TRUE
                               AND COALESCE(rc2.health_status, '') = 'ONLINE'
                               AND COALESCE(rc2.last_heartbeat_at >= :staleCutoff, FALSE)
                               AND COALESCE(vds2.monitored, FALSE) = TRUE
                               AND COALESCE(vds2.vision_status, '') = 'OCCUPIED'
                               AND NOT EXISTS (
                                   SELECT 1 FROM desk_sessions dss2
                                   WHERE dss2.desk_id = d2.id AND dss2.status = 'ACTIVE'
                               )
                           )
                           AND EXISTS (
                               SELECT 1
                               FROM outlet_ports op
                               WHERE op.desk_id = d2.id
                                 AND op.outlet_type = :outletType
                                 AND op.status = 'AVAILABLE'
                           )
                     )
                    """);
            params.put("outletType", outletType.name());
        } else if (filterAvailable) {
            sql.append(" AND COALESCE(ds.available_desks_count, 0) > 0");
        }

        sql.append("""
                 ORDER BY (sr.powerlink_enabled AND NOT sr.view_only) DESC,
                          (COALESCE(ds.available_desks_count, 0) > 0) DESC,
                          COALESCE(ds.free_ports, 0) DESC,
                          sr.building_id ASC,
                          sr.floor_number ASC,
                          sr.code ASC
                """);

        return jdbcClient.sql(sql.toString())
                .params(params)
                .query((rs, _) -> mapRoomSummary(rs))
                .list();
    }

    public int countExcludedViewOnlyRooms(Long buildingId, String queryPattern) {
        StringBuilder sql = new StringBuilder("""
                SELECT COUNT(*)::INT
                FROM rooms r
                JOIN buildings b ON b.id = r.building_id
                WHERE (b.powerlink_enabled = FALSE OR r.view_only = TRUE)
                """);
        Map<String, Object> params = new ConcurrentHashMap<>();
        if (buildingId != null) {
            sql.append(" AND r.building_id = :buildingId");
            params.put(PARAM_BUILDING_ID, buildingId);
        }
        if (queryPattern != null && !queryPattern.isBlank()) {
            sql.append(" AND UPPER(r.code) LIKE :queryPattern ESCAPE '\\'");
            params.put(PARAM_QUERY_PATTERN, queryPattern);
        }
        return jdbcClient.sql(sql.toString())
                .params(params)
                .query(Integer.class)
                .single();
    }

    private BuildingSummaryResponse mapBuildingSummary(
            ResultSet rs,
            Map<String, List<BuildingFloorSummaryDto>> floorsByBuilding
    ) throws SQLException {
        String code = rs.getString("code");
        boolean powerLinkEnabled = rs.getBoolean("powerlink_enabled");
        List<BuildingFloorSummaryDto> floors = floorsByBuilding.getOrDefault(code, List.of());
        return new BuildingSummaryResponse(
                code,
                rs.getString("name_vi"),
                rs.getString("name_en"),
                rs.getString("name_ja"),
                rs.getString("zone"),
                powerLinkEnabled,
                rs.getInt("floors"),
                rs.getDouble("map_x"),
                rs.getDouble("map_z"),
                rs.getDouble("footprint_w"),
                rs.getDouble("footprint_d"),
                rs.getDouble("height"),
                rs.getString("silhouette_type"),
                rs.getString("architectural_cues"),
                BuildingArchitecturalCueRegistry.keysFor(code),
                rs.getLong("total_desks"),
                rs.getLong("available_ports_count"),
                rs.getLong("nearby_counters_count"),
                !powerLinkEnabled,
                floors
        );
    }

    private BuildingFloorSummaryDto mapFloorSummary(ResultSet rs) throws SQLException {
        return new BuildingFloorSummaryDto(
                rs.getInt(COL_FLOOR_NUMBER),
                rs.getString("function_code"),
                rs.getString(COL_LABEL_VI),
                rs.getString(COL_LABEL_EN),
                rs.getString(COL_LABEL_JA),
                rs.getBoolean(COL_HAS_VERIFIED_ROOMS),
                rs.getString("verification_note_vi"),
                rs.getString("verification_note_en"),
                rs.getString("verification_note_ja")
        );
    }

    private RoomSummaryResponse mapRoomSummary(ResultSet rs) throws SQLException {
        int availableDesks = rs.getInt("available_desks_count");
        boolean viewOnly = rs.getBoolean("view_only") || !rs.getBoolean("powerlink_enabled");
        return new RoomSummaryResponse(
                rs.getString("code"),
                rs.getString("name_vi"),
                rs.getString("name_en"),
                rs.getString("name_ja"),
                rs.getString(COL_BUILDING_CODE),
                rs.getInt(COL_FLOOR_NUMBER),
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
                mapOutletTypes(rs),
                rs.getBoolean("is_estimated"),
                viewOnly,
                rs.getString("source_ref"),
                rs.getBoolean("has_camera")
        );
    }

    public static List<OutletType> mapOutletTypes(ResultSet rs) throws SQLException {
        Array sqlArray = rs.getArray("outlet_types");
        if (sqlArray == null) {
            return List.of();
        }
        try {
            Object rawArray = sqlArray.getArray();
            if (rawArray instanceof Object[] values) {
                return Arrays.stream(values)
                        .map(value -> OutletType.valueOf(String.valueOf(value)))
                        .toList();
            }
            return List.of();
        } finally {
            sqlArray.free();
        }
    }
}
