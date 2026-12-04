package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.scheduler.enabled=false")
class ExplainAnalyzeM3IT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @AfterEach
    void cleanupSyntheticRows() {
        jdbcTemplate.update("DELETE FROM desk_reports WHERE student_code LIKE '2029%'");
        jdbcTemplate.update("DELETE FROM app_users WHERE username LIKE '2029%'");
    }

    @Test
    void verifiesV5AppUsersAndDeskReportsQueriesUseExpectedIndexes() {
        String syntheticHash = passwordEncoder.encode("SyntheticIt#2026");
        jdbcTemplate.update("""
                INSERT INTO app_users (
                    username, password_hash, role, display_name, student_code, enabled
                )
                SELECT '2029' || LPAD(g::TEXT, 4, '0'),
                       ?,
                       'ROLE_STUDENT',
                       'Synthetic Student ' || g::TEXT,
                       '2029' || LPAD(g::TEXT, 4, '0'),
                       TRUE
                FROM generate_series(1, 60) AS g
                """, syntheticHash);

        jdbcTemplate.update("""
                INSERT INTO desk_reports (
                    desk_id, student_code, reported_status, note, created_at, status
                )
                SELECT (SELECT id FROM desks ORDER BY id ASC LIMIT 1),
                       '2029' || LPAD(g::TEXT, 4, '0'),
                       'MAINTENANCE',
                       'Synthetic report ' || g::TEXT,
                       NOW() - (g || ' minutes')::INTERVAL,
                       CASE WHEN g % 2 = 0 THEN 'OPEN' ELSE 'RESOLVED' END
                FROM generate_series(1, 60) AS g
                """);

        // Populate PostgreSQL visibility map so Index-Only Scan achieves Heap Fetches: 0.
        jdbcTemplate.execute("VACUUM ANALYZE app_users, desk_reports");

        transactionTemplate.executeWithoutResult(_ -> {
            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            String loginPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT password_hash, role, display_name, student_code, assigned_counter_id
                    FROM app_users
                    WHERE username = '20290025'
                      AND enabled = TRUE
                    """);
            assertThat(loginPlan)
                    .contains("Index Only Scan using idx_app_users_active_login")
                    .contains("Heap Fetches: 0");

            String reportsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, desk_id, student_code, reported_status, status, created_at
                    FROM desk_reports
                    WHERE status = 'OPEN'
                    ORDER BY created_at DESC, id DESC
                    LIMIT 50
                    """);
            assertThat(reportsPlan).contains("idx_desk_reports_status_created");
        });
    }

    private String explain(String query) {
        List<String> lines = jdbcTemplate.queryForList(query, String.class);
        return String.join("\n", lines);
    }
}
