package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.scheduler.enabled=false")
class ExplainAnalyzeR25RoomsIT {

    private static final Logger log = LoggerFactory.getLogger(ExplainAnalyzeR25RoomsIT.class);
    private static final Pattern EXECUTION_TIME_PATTERN = Pattern.compile("Execution Time:\\s+([0-9.]+)\\s+ms");

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Test
    void roomCatalogAndFloorMapQueriesScaleUnder310RoomsAnd86FloorsDataset() {
        jdbcTemplate.execute("VACUUM ANALYZE buildings, building_floors, rooms, desks, outlet_ports");

        Integer roomCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rooms", Integer.class);
        Integer floorCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM building_floors", Integer.class);
        Integer deskCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM desks", Integer.class);
        assertThat(roomCount).isEqualTo(310);
        assertThat(floorCount).isEqualTo(86);
        assertThat(deskCount).isGreaterThan(1500);

        List<String> catalogPlan = explain("""
                WITH scoped_rooms AS (
                    SELECT r.id, r.code, b.code AS building_code, b.powerlink_enabled, r.floor_number,
                           r.room_profile, r.capacity_seats, r.is_estimated, r.view_only
                    FROM rooms r
                    JOIN buildings b ON b.id = r.building_id
                ),
                ds AS (
                    SELECT d.room_id,
                           COUNT(*) AS total_desks,
                           COALESCE(SUM(CASE
                               WHEN d.has_outlet = TRUE AND d.status IN ('AVAILABLE', 'IN_USE')
                               THEN d.free_ports
                               ELSE 0
                           END), 0) AS free_ports
                    FROM desks d
                    JOIN scoped_rooms sr ON sr.id = d.room_id
                    GROUP BY d.room_id
                )
                SELECT sr.code, sr.building_code, sr.floor_number, sr.is_estimated, sr.view_only,
                       COALESCE(ds.total_desks, 0) AS total_desks,
                       COALESCE(ds.free_ports, 0) AS free_ports
                FROM scoped_rooms sr
                LEFT JOIN ds ON ds.room_id = sr.id
                ORDER BY (sr.powerlink_enabled AND NOT sr.view_only) DESC, sr.code ASC
                """);

        double catalogMs = extractExecutionMs(catalogPlan);
        log.info("R27_CATALOG_EXPLAIN_MS={} plan={}", catalogMs, String.join(" | ", catalogPlan));
        assertThat(catalogMs).isLessThan(100.0);

        List<String> tcFloor5Plan = explain("""
                SELECT d.id, d.desk_code, d.grid_x, d.grid_y, d.status, d.free_ports,
                       op.id AS port_id, op.port_index, op.outlet_type, op.status AS port_status
                FROM rooms r
                JOIN buildings b ON b.id = r.building_id
                JOIN desks d ON d.room_id = r.id
                LEFT JOIN outlet_ports op ON op.desk_id = d.id
                WHERE b.code = 'TC'
                  AND r.floor_number = 5
                ORDER BY r.code ASC, d.grid_y ASC, d.grid_x ASC, op.port_index ASC
                """);

        double floorMs = extractExecutionMs(tcFloor5Plan);
        log.info("R27_TC_F5_EXPLAIN_MS={} plan={}", floorMs, String.join(" | ", tcFloor5Plan));
        assertThat(floorMs).isLessThan(50.0);
        assertThat(String.join("\n", tcFloor5Plan)).containsAnyOf("Index Scan", "Bitmap Index Scan", "Index Only Scan");

        transactionTemplate.executeWithoutResult(status -> {
            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            List<String> buildingFloorsPlan = explain("""
                    SELECT floor_number, function_code, label_vi, label_en, label_ja,
                           has_verified_rooms, verification_note_vi, verification_note_en, verification_note_ja
                    FROM building_floors
                    WHERE building_id = (SELECT id FROM buildings WHERE code = 'C7')
                      AND floor_number = 6
                    """);
            String buildingFloorsText = String.join("\n", buildingFloorsPlan);
            log.info("R27_BUILDING_FLOORS_EXPLAIN plan={}", String.join(" | ", buildingFloorsPlan));
            assertThat(buildingFloorsText).contains("Index Only Scan using idx_building_floors_building_floor");

            List<String> upperCodePlan = explain("""
                    SELECT r.id, r.code, r.view_only, r.source_ref
                    FROM rooms r
                    WHERE UPPER(r.code) = UPPER('C7-614m')
                    """);
            String upperCodeText = String.join("\n", upperCodePlan);
            log.info("R27_UPPER_ROOM_CODE_EXPLAIN plan={}", String.join(" | ", upperCodePlan));
            assertThat(upperCodeText).contains("idx_rooms_upper_code");
        });
    }

    private List<String> explain(String sql) {
        return jdbcTemplate.queryForList("EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) " + sql, String.class);
    }

    private static double extractExecutionMs(List<String> planLines) {
        for (String line : planLines) {
            Matcher matcher = EXECUTION_TIME_PATTERN.matcher(line);
            if (matcher.find()) {
                return Double.parseDouble(matcher.group(1));
            }
        }
        throw new AssertionError("Missing Execution Time in EXPLAIN output: " + planLines);
    }
}
