package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
class ExplainAnalyzeM2BIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Test
    void verifiesM2bTopologyAndOutletQueriesUseExpectedIndexes() {
        jdbcTemplate.execute(
                "VACUUM ANALYZE buildings, rooms, desks, outlet_ports, desk_sessions, desk_reports"
        );

        transactionTemplate.executeWithoutResult(status -> {
            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            String roomsCoverPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT room_profile, capacity_seats, noise_level, has_near_window
                    FROM rooms
                    WHERE building_id = (SELECT id FROM buildings WHERE code = 'D9')
                    ORDER BY floor_number, code
                    """);
            assertThat(roomsCoverPlan)
                    .contains("Index Only Scan using idx_rooms_building_cover")
                    .contains("Heap Fetches: 0");

            String desksCoverPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT zone, status, total_ports, free_ports, has_outlet, elevation_level
                    FROM desks
                    WHERE room_id = (SELECT id FROM rooms WHERE code = 'D9-501')
                    ORDER BY desk_code
                    """);
            assertThat(desksCoverPlan)
                    .contains("Index Only Scan using idx_desks_room_cover")
                    .contains("Heap Fetches: 0");

            String desksMapPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, desk_code, grid_x, grid_y, elevation_level, zone, has_outlet,
                           status, total_ports, free_ports, extension_cord_recommended, last_verified_at
                    FROM desks
                    WHERE room_id = (SELECT id FROM rooms WHERE code = 'D9-501')
                    ORDER BY desk_code ASC
                    """);
            assertThat(desksMapPlan)
                    .doesNotContain("Seq Scan")
                    .containsAnyOf("idx_desks_room_cover", "ux_desks_room_code");

            String portsBatchPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT op.id, op.desk_id, op.port_index, op.outlet_type, op.status
                    FROM outlet_ports op
                    JOIN desks d ON d.id = op.desk_id
                    WHERE d.room_id = (SELECT id FROM rooms WHERE code = 'D9-501')
                    ORDER BY op.desk_id ASC, op.port_index ASC
                    """);
            assertThat(portsBatchPlan)
                    .doesNotContain("Seq Scan on outlet_ports")
                    .containsAnyOf("idx_outlet_ports_desk_cover", "ux_outlet_ports_desk_idx");

            String activeHoldersPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT ds.desk_id, ds.student_code
                    FROM desk_sessions ds
                    JOIN desks d ON d.id = ds.desk_id
                    WHERE d.room_id = (SELECT id FROM rooms WHERE code = 'D9-501')
                      AND ds.status = 'ACTIVE'
                    ORDER BY ds.checked_in_at DESC, ds.id DESC
                    """);
            assertThat(activeHoldersPlan).contains("idx_desk_sessions_desk_active");

            // Add temporary in-tx sessions (rolled back) so planner prefers ux_desk_sessions_active_student.
            jdbcTemplate.update("""
                    INSERT INTO desk_sessions (
                        desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                    )
                    SELECT (SELECT id FROM desks ORDER BY id ASC LIMIT 1),
                           '2029' || LPAD(g::TEXT, 4, '0'),
                           (SELECT id FROM class_shifts WHERE code = 'CA_1'),
                           1,
                           'ACTIVE',
                           NOW(),
                           NOW() + INTERVAL '1 hour'
                    FROM generate_series(1, 50) AS g
                    """);
            jdbcTemplate.execute("ANALYZE desk_sessions");

            String activeStudentPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT ds.id, ds.desk_id, ds.status
                    FROM desk_sessions ds
                    WHERE ds.student_code = '20219999'
                      AND ds.status = 'ACTIVE'
                    LIMIT 1
                    """);
            assertThat(activeStudentPlan).contains("ux_desk_sessions_active_student");
            status.setRollbackOnly();
        });
    }

    private String explain(String query) {
        List<String> lines = jdbcTemplate.queryForList(query, String.class);
        return String.join("\n", lines);
    }
}
