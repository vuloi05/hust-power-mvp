package vn.edu.hust.powerlink.topology;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class TopologyQueryRepository {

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
                           WHEN d.has_outlet = TRUE AND d.status IN ('AVAILABLE', 'IN_USE')
                           THEN d.free_ports
                           ELSE 0
                       END), 0) AS available_ports_count
                FROM rooms r
                JOIN desks d ON d.room_id = r.id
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

    private final JdbcClient jdbcClient;

    public TopologyQueryRepository(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    public List<BuildingSummaryResponse> findBuildingSummaries() {
        return jdbcClient.sql(BUILDING_SUMMARY_SQL)
                .query((rs, _) -> mapBuildingSummary(rs))
                .list();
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
        params.put("deskMinPorts", deskMinPorts);

        if (buildingId != null) {
            cteFilter.append(" AND r.building_id = :buildingId");
            params.put("buildingId", buildingId);
        }
        if (queryPattern != null && !queryPattern.isBlank()) {
            cteFilter.append(" AND UPPER(r.code) LIKE :queryPattern ESCAPE '\\'");
            params.put("queryPattern", queryPattern);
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
                           r.floor_number,
                           r.room_profile,
                           r.capacity_seats,
                           r.layout_width,
                           r.layout_height,
                           r.noise_level,
                           r.has_near_window,
                           r.is_estimated
                    FROM rooms r
                    JOIN buildings b ON b.id = r.building_id
                    WHERE b.powerlink_enabled = TRUE
                """);
        sql.append(cteFilter);
        sql.append("""
                ),
                ds AS (
                    SELECT d.room_id,
                           COUNT(*) AS total_desks,
                           COALESCE(SUM(CASE
                               WHEN d.has_outlet = TRUE AND d.status IN ('AVAILABLE', 'IN_USE')
                               THEN d.free_ports
                               ELSE 0
                           END), 0) AS free_ports,
                           COALESCE(SUM(d.total_ports), 0) AS total_ports,
                           COUNT(*) FILTER (
                               WHERE d.has_outlet = TRUE
                                 AND d.status IN ('AVAILABLE', 'IN_USE')
                                 AND d.free_ports >= :deskMinPorts
                           ) AS available_desks_count
                    FROM desks d
                    JOIN scoped_rooms sr ON sr.id = d.room_id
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
                       sr.floor_number,
                       sr.room_profile,
                       sr.capacity_seats,
                       sr.layout_width,
                       sr.layout_height,
                       sr.noise_level,
                       sr.has_near_window,
                       sr.is_estimated,
                       COALESCE(ds.total_desks, 0) AS total_desks,
                       COALESCE(ds.free_ports, 0) AS free_ports,
                       COALESCE(ds.total_ports, 0) AS total_ports,
                       COALESCE(ds.available_desks_count, 0) AS available_desks_count,
                       ot.outlet_types
                FROM scoped_rooms sr
                LEFT JOIN ds ON ds.room_id = sr.id
                LEFT JOIN ot ON ot.room_id = sr.id
                WHERE 1 = 1
                """);

        if (outletType != null) {
            sql.append("""
                     AND EXISTS (
                         SELECT 1
                         FROM desks d2
                         WHERE d2.room_id = sr.id
                           AND d2.has_outlet = TRUE
                           AND d2.status IN ('AVAILABLE', 'IN_USE')
                           AND d2.free_ports >= :deskMinPorts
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
                 ORDER BY (COALESCE(ds.available_desks_count, 0) > 0) DESC,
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

    private BuildingSummaryResponse mapBuildingSummary(ResultSet rs) throws SQLException {
        String code = rs.getString("code");
        return new BuildingSummaryResponse(
                code,
                rs.getString("name_vi"),
                rs.getString("name_en"),
                rs.getString("name_ja"),
                rs.getString("zone"),
                rs.getBoolean("powerlink_enabled"),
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
                rs.getLong("nearby_counters_count")
        );
    }

    private RoomSummaryResponse mapRoomSummary(ResultSet rs) throws SQLException {
        int availableDesks = rs.getInt("available_desks_count");
        return new RoomSummaryResponse(
                rs.getString("code"),
                rs.getString("name_vi"),
                rs.getString("name_en"),
                rs.getString("name_ja"),
                rs.getString("building_code"),
                rs.getInt("floor_number"),
                rs.getString("room_profile"),
                rs.getInt("capacity_seats"),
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
                rs.getBoolean("is_estimated")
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
