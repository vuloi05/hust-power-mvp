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
class ExplainAnalyzeBaselineIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Test
    void verifiesCoveringIndexOnlyScansAndPartialSweeperIndexScans() {
        // Populate PostgreSQL visibility map so Index-Only Scans achieve Heap Fetches: 0.
        jdbcTemplate.execute(
                "VACUUM ANALYZE rooms, desks, lending_counters, power_holds, desk_sessions, power_loans"
        );

        transactionTemplate.executeWithoutResult(status -> {
            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            String roomsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT room_profile, capacity_seats, noise_level, has_near_window
                    FROM rooms
                    WHERE building_id = (SELECT id FROM buildings WHERE code = 'D9')
                    ORDER BY floor_number, code
                    """);
            assertThat(roomsPlan)
                    .contains("Index Only Scan using idx_rooms_building_cover")
                    .contains("Heap Fetches: 0");

            String desksPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT zone, status, total_ports, free_ports, has_outlet, elevation_level
                    FROM desks
                    WHERE room_id = (SELECT id FROM rooms WHERE code = 'D9-401')
                    ORDER BY desk_code
                    """);
            assertThat(desksPlan)
                    .contains("Index Only Scan using idx_desks_room_cover")
                    .contains("Heap Fetches: 0");

            String countersPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT available_batteries, total_batteries, available_extension_cords, floor_number
                    FROM lending_counters
                    WHERE building_id = (SELECT id FROM buildings WHERE code = 'TQB')
                    ORDER BY code
                    """);
            assertThat(countersPlan)
                    .contains("Index Only Scan using idx_counters_building_cover")
                    .contains("Heap Fetches: 0");

            String holdsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, counter_id, need_extension_cord
                    FROM power_holds
                    WHERE status = 'HELD' AND expires_at < NOW()
                    ORDER BY expires_at, id
                    LIMIT 100
                    FOR UPDATE SKIP LOCKED
                    """);
            assertThat(holdsPlan).contains("idx_power_holds_expiry");

            String sessionsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, desk_id, port_count
                    FROM desk_sessions
                    WHERE status = 'ACTIVE' AND auto_reset_at < NOW()
                    ORDER BY auto_reset_at, id
                    LIMIT 100
                    FOR UPDATE SKIP LOCKED
                    """);
            assertThat(sessionsPlan).contains("idx_desk_sessions_autoreset");

            String loansPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, counter_id
                    FROM power_loans
                    WHERE status = 'ACTIVE' AND due_at < NOW()
                    ORDER BY due_at, id
                    LIMIT 100
                    FOR UPDATE SKIP LOCKED
                    """);
            assertThat(loansPlan).contains("idx_power_loans_due");
        });
    }

    private String explain(String query) {
        List<String> lines = jdbcTemplate.queryForList(query, String.class);
        return String.join("\n", lines);
    }
}
