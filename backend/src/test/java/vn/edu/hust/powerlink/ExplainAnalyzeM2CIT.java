package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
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
class ExplainAnalyzeM2CIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Test
    void verifiesM2cLendingAndSweeperQueriesUseExpectedPostgresIndexes() {
        jdbcTemplate.execute(
                "VACUUM ANALYZE lending_counters, battery_units, power_holds, power_loans, desk_sessions"
        );

        transactionTemplate.executeWithoutResult(status -> {
            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            String countersCoverPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT available_batteries, total_batteries, available_extension_cords, floor_number
                    FROM lending_counters
                    WHERE building_id = (SELECT id FROM buildings WHERE code = 'TQB')
                    ORDER BY code
                    """);
            assertThat(countersCoverPlan)
                    .contains("Index Only Scan using idx_counters_building_cover")
                    .contains("Heap Fetches: 0");

            String availableBatteryPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, counter_id, serial_code, charge_percent, status
                    FROM battery_units
                    WHERE counter_id = (SELECT id FROM lending_counters WHERE code = 'D9-T1')
                      AND status = 'AVAILABLE'
                    ORDER BY id ASC
                    LIMIT 1
                    FOR UPDATE
                    """);
            assertThat(availableBatteryPlan).contains("idx_battery_units_available");

            // Insert temporary synthetic rows inside rolled-back transaction so planner uses M2C partial indexes.
            jdbcTemplate.update("""
                    INSERT INTO power_holds (
                        counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
                        status, held_at, expires_at
                    )
                    SELECT (SELECT id FROM lending_counters ORDER BY id ASC LIMIT 1),
                           '2029' || LPAD(g::TEXT, 4, '0'),
                           'PL-EXP-' || LPAD(g::TEXT, 4, '0'),
                           'powerlink://hold/PL-EXP-' || LPAD(g::TEXT, 4, '0') || '/2029' || LPAD(g::TEXT, 4, '0'),
                           FALSE,
                           'HELD',
                           NOW() - INTERVAL '10 minutes',
                           NOW() - INTERVAL '1 minute'
                    FROM generate_series(1, 50) AS g
                    """);

            // Insert 50 synthetic battery_units inside rolled-back tx so V3 ux_power_loans_active_battery passes.
            jdbcTemplate.update("""
                    INSERT INTO battery_units (counter_id, serial_code, charge_percent, status)
                    SELECT (SELECT id FROM lending_counters ORDER BY id ASC LIMIT 1),
                           'M2C-BAT-' || LPAD(g::TEXT, 4, '0'),
                           100,
                           'LOANED'
                    FROM generate_series(1, 50) AS g
                    """);

            jdbcTemplate.update("""
                    INSERT INTO power_loans (
                        counter_id, battery_unit_id, student_code, has_extension_cord,
                        status, checked_out_at, due_at
                    )
                    SELECT (SELECT id FROM lending_counters ORDER BY id ASC LIMIT 1),
                           bu.id,
                           '2029' || LPAD(ROW_NUMBER() OVER (ORDER BY bu.id)::TEXT, 4, '0'),
                           FALSE,
                           'ACTIVE',
                           NOW() - INTERVAL '3 hours',
                           NOW() - INTERVAL '1 minute'
                    FROM battery_units bu
                    WHERE bu.serial_code LIKE 'M2C-BAT-%'
                    ORDER BY bu.id ASC
                    """);

            jdbcTemplate.update("""
                    INSERT INTO desk_sessions (
                        desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                    )
                    SELECT (SELECT id FROM desks ORDER BY id ASC LIMIT 1),
                           '2029' || LPAD(g::TEXT, 4, '0'),
                           (SELECT id FROM class_shifts WHERE code = 'CA_1'),
                           1,
                           'ACTIVE',
                           NOW() - INTERVAL '2 hours',
                           NOW() - INTERVAL '1 minute'
                    FROM generate_series(1, 50) AS g
                    """);

            jdbcTemplate.execute("ANALYZE power_holds, power_loans, desk_sessions");

            String holdExpiryPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, counter_id, need_extension_cord
                    FROM power_holds
                    WHERE status = 'HELD'
                      AND expires_at < NOW()
                    ORDER BY expires_at ASC, id ASC
                    LIMIT 100
                    FOR UPDATE SKIP LOCKED
                    """);
            assertThat(holdExpiryPlan).contains("idx_power_holds_expiry");

            String deskAutoResetPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT ds.id AS session_id, ds.desk_id, ds.port_count, d.has_outlet, d.status AS desk_status
                    FROM desk_sessions ds
                    JOIN desks d ON d.id = ds.desk_id
                    WHERE ds.status = 'ACTIVE'
                      AND ds.auto_reset_at <= NOW()
                    ORDER BY ds.auto_reset_at ASC, ds.id ASC
                    LIMIT 100
                    FOR UPDATE OF ds, d SKIP LOCKED
                    """);
            assertThat(deskAutoResetPlan).contains("idx_desk_sessions_autoreset");

            String loanDuePlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id
                    FROM power_loans
                    WHERE status = 'ACTIVE'
                      AND due_at < NOW()
                    ORDER BY due_at ASC, id ASC
                    LIMIT 100
                    FOR UPDATE SKIP LOCKED
                    """);
            assertThat(loanDuePlan).contains("idx_power_loans_due");

            String activeHoldStudentPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id
                    FROM power_holds
                    WHERE student_code = '20290001'
                      AND status = 'HELD'
                    LIMIT 1
                    """);
            assertThat(activeHoldStudentPlan).contains("ux_power_holds_active_student");

            String activeLoanStudentPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id
                    FROM power_loans
                    WHERE student_code = '20290001'
                      AND status IN ('ACTIVE', 'OVERDUE')
                    LIMIT 1
                    """);
            assertThat(activeLoanStudentPlan).contains("ux_power_loans_active_student");

            status.setRollbackOnly();
        });
    }

    private String explain(String query) {
        List<String> lines = jdbcTemplate.queryForList(query, String.class);
        return String.join("\n", lines);
    }
}
