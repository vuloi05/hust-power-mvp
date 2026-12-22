package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("prod")
@Import(ProdFlywayCleanupIT.ProdPostgresConfig.class)
@TestPropertySource(properties = {
    "powerlink.security.auth-secret=prod-cleanup-it-secret-key-at-least-32-chars!!",
    "powerlink.security.admin-bootstrap-password=ProdCleanupAdmin#2026",
    "powerlink.security.staff-bootstrap-password=ProdCleanupStaff#2026",
    "powerlink.security.demo-seed-auth-enabled=false",
    "powerlink.security.cookie-secure=true",
    "powerlink.mail.mode=disabled",
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false"
})
class ProdFlywayCleanupIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private DataSource dataSource;

    @AfterAll
    static void stopIsolatedProdContainer() {
        ProdPostgresConfig.PROD_POSTGRES.stop();
    }

    @Test
    void freshProdMigrationCleansSeedDemoOperationalDataWhilePreservingTqbT4AndUsers() {
        List<Map<String, Object>> historyRows = jdbcTemplate.queryForList(
                "SELECT version, script, success FROM flyway_schema_history ORDER BY installed_rank"
        );
        assertThat(historyRows).hasSize(27);
        assertThat(historyRows).extracting(row -> String.valueOf(row.get("version")))
                .containsExactly(
                        "1", "2", "3", "5", "6", "7", "8", "9", "10", "11",
                        "13", "14", "15", "17", "18", "19", "21", "22", "23", "24", "25", "26", "28", "30",
                        "31", "32", "34"
                );
        Integer presentationDemoStudents = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users "
                        + "WHERE username LIKE '203000%' AND role = 'ROLE_STUDENT' "
                        + "AND enabled = TRUE AND bootstrap_disabled = FALSE "
                        + "AND email_verified = TRUE AND password_hash LIKE '$2a$10$%'",
                Integer.class
        );
        assertThat(presentationDemoStudents).isEqualTo(45);
        Map<String, Object> d4201Cam = jdbcTemplate.queryForMap(
                "SELECT loop_duration_ms, notice_text_vi, notice_text_en, notice_text_ja "
                        + "FROM room_cameras WHERE camera_code = 'CAM-D4-201'"
        );
        assertThat(d4201Cam.get("loop_duration_ms")).isEqualTo(116000L);
        assertThat(String.valueOf(d4201Cam.get("notice_text_vi")))
                .startsWith("Video minh họa")
                .contains("AIRC-SMARTCLASS, CC BY 4.0");
        assertThat(String.valueOf(d4201Cam.get("notice_text_en")))
                .contains("NOT a HUST camera")
                .contains("AIRC-SMARTCLASS, CC BY 4.0");
        assertThat(String.valueOf(d4201Cam.get("notice_text_ja")))
                .contains("HUSTのカメラではありません")
                .contains("AIRC-SMARTCLASS, CC BY 4.0");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE email_verified = FALSE",
                Integer.class
        )).isZero();
        Boolean authProviderConstraintValidated = jdbcTemplate.queryForObject(
                """
                SELECT c.convalidated
                FROM pg_constraint c
                JOIN pg_class t ON t.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = 'public'
                  AND t.relname = 'app_users'
                  AND c.conname = 'chk_app_users_auth_provider'
                """,
                Boolean.class
        );
        assertThat(authProviderConstraintValidated).isTrue();

        Map<String, Object> settings = jdbcTemplate.queryForMap(
                "SELECT allow_walk_in_unregistered_checkout, max_loan_duration_minutes, "
                        + "loan_reminder_minutes, extension_window_minutes "
                        + "FROM lending_settings WHERE id = 1"
        );
        assertThat(settings.get("allow_walk_in_unregistered_checkout")).isEqualTo(Boolean.FALSE);
        assertThat(settings.get("max_loan_duration_minutes")).isEqualTo(120);
        assertThat(settings.get("loan_reminder_minutes")).isEqualTo(10);
        assertThat(settings.get("extension_window_minutes")).isEqualTo(120);

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM power_holds", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM power_loans", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM desk_reports", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM desk_sessions", Integer.class)).isZero();

        Integer tqb401InUse = jdbcTemplate.queryForObject(
                """
                SELECT COUNT(*)
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'TQB-401'
                  AND d.status = 'IN_USE'
                """,
                Integer.class
        );
        assertThat(tqb401InUse).isZero();

        String d9501A2Status = jdbcTemplate.queryForObject(
                """
                SELECT d.status
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'D9-501' AND d.desk_code = 'A2'
                """,
                String.class
        );
        assertThat(d9501A2Status).isEqualTo("AVAILABLE");

        assertCounterStock("TC-T1", 6, 8);
        assertCounterStock("D4-T1", 5, 8);
        assertCounterStock("D9-T1", 6, 10);
        assertCounterStock("TQB-T3", 7, 10);
        // Intentional 0/10 fixture on TQB-T4 must remain untouched (9 CHARGING + 1 MAINTENANCE).
        assertCounterStock("TQB-T4", 0, 10);

        String adminEmail = jdbcTemplate.queryForObject(
                "SELECT email FROM app_users WHERE username = 'admin_hust'",
                String.class
        );
        assertThat(adminEmail).isEqualTo("admin@hustpower.id.vn");

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rooms", Integer.class)).isEqualTo(310);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE is_estimated = FALSE", Integer.class
        )).isEqualTo(17);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE is_estimated = TRUE", Integer.class
        )).isEqualTo(293);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE view_only = TRUE", Integer.class
        )).isEqualTo(183);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM building_floors", Integer.class
        )).isEqualTo(86);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT floor_count FROM buildings WHERE code = 'D6'", Integer.class
        )).isEqualTo(4);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desks d JOIN rooms r ON r.id = d.room_id WHERE r.view_only = TRUE",
                Integer.class
        )).isZero();

        Integer deskPortMismatches = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM desks d
                LEFT JOIN (
                    SELECT desk_id,
                           COUNT(*) AS total_cnt,
                           COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS free_cnt
                    FROM outlet_ports
                    GROUP BY desk_id
                ) op ON op.desk_id = d.id
                WHERE d.total_ports <> COALESCE(op.total_cnt, 0)
                   OR d.free_ports <> COALESCE(op.free_cnt, 0)
                """, Integer.class);
        assertThat(deskPortMismatches).isZero();
    }

    @Test
    void upgradedPreV8DatabaseRestoresOnlyUnreturnedDemoLoansAndPreservesRealUsers() throws SQLException {
        String upgradeSchema = "prod_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }

        Flyway preUpgrade = Flyway.configure()
                .dataSource(dataSource)
                .schemas(upgradeSchema)
                .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                .target("5")
                .load();
        preUpgrade.migrate();

        // Simulate an already-running prod DB: real Google users (LOCAL_AND_GOOGLE & GOOGLE)
        // + PL-TC-T1-07 already returned as CHARGING.
        jdbcTemplate.update(
                """
                INSERT INTO prod_upgrade_it.app_users (
                    username, password_hash, role, display_name, student_code,
                    email, enabled, auth_provider, must_set_password, token_version
                ) VALUES (
                    'G_realprod01', '$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G',
                    'ROLE_STUDENT', 'Real Prod Student', 'G_realprod01',
                    'real.student@sis.hust.edu.vn', TRUE, 'LOCAL_AND_GOOGLE', FALSE, 1
                ), (
                    'G_realprod02', NULL,
                    'ROLE_STUDENT', 'Real Prod Google Only', 'G_realprod02',
                    'real.googleonly@sis.hust.edu.vn', TRUE, 'GOOGLE', TRUE, 1
                )
                """
        );
        jdbcTemplate.update(
                """
                UPDATE prod_upgrade_it.power_loans pl
                SET status = 'RETURNED',
                    returned_at = NOW()
                FROM prod_upgrade_it.battery_units bu
                WHERE pl.battery_unit_id = bu.id
                  AND bu.serial_code = 'PL-TC-T1-07'
                """
        );
        jdbcTemplate.update(
                """
                UPDATE prod_upgrade_it.battery_units
                SET status = 'CHARGING',
                    charge_percent = 50
                WHERE serial_code = 'PL-TC-T1-07'
                """
        );

        Flyway prodUpgrade = Flyway.configure()
                .dataSource(dataSource)
                .schemas(upgradeSchema)
                .locations(
                        "classpath:db/migration/schema",
                        "classpath:db/migration/seed",
                        "classpath:db/migration/prod"
                )
                .load();
        prodUpgrade.migrate();

        Map<String, Object> realProd1 = jdbcTemplate.queryForMap(
                "SELECT enabled, auth_provider, must_set_password, email_verified "
                        + "FROM prod_upgrade_it.app_users WHERE username = 'G_realprod01'"
        );
        assertThat(realProd1.get("enabled")).isEqualTo(Boolean.TRUE);
        assertThat(realProd1.get("auth_provider")).isEqualTo("LOCAL");
        assertThat(realProd1.get("must_set_password")).isEqualTo(Boolean.FALSE);
        assertThat(realProd1.get("email_verified")).isEqualTo(Boolean.TRUE);

        Map<String, Object> realProd2 = jdbcTemplate.queryForMap(
                "SELECT enabled, auth_provider, must_set_password, email_verified "
                        + "FROM prod_upgrade_it.app_users WHERE username = 'G_realprod02'"
        );
        assertThat(realProd2.get("enabled")).isEqualTo(Boolean.TRUE);
        assertThat(realProd2.get("auth_provider")).isEqualTo("LOCAL");
        assertThat(realProd2.get("must_set_password")).isEqualTo(Boolean.TRUE);
        assertThat(realProd2.get("email_verified")).isEqualTo(Boolean.TRUE);

        // Already-returned TC-T1 loan must NOT double-increment TC-T1 available_batteries (stays 5/8).
        Integer tcAvail = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM prod_upgrade_it.lending_counters WHERE code = 'TC-T1'",
                Integer.class
        );
        String tcUnitStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM prod_upgrade_it.battery_units WHERE serial_code = 'PL-TC-T1-07'",
                String.class
        );
        assertThat(tcAvail).isEqualTo(5);
        assertThat(tcUnitStatus).isEqualTo("CHARGING");

        // Still-OVERDUE D4-T1 demo loan must be deleted and its unit/counter restored (4 -> 5).
        Integer d4Avail = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM prod_upgrade_it.lending_counters WHERE code = 'D4-T1'",
                Integer.class
        );
        String d4UnitStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM prod_upgrade_it.battery_units WHERE serial_code = 'PL-D4-T1-07'",
                String.class
        );
        assertThat(d4Avail).isEqualTo(5);
        assertThat(d4UnitStatus).isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM prod_upgrade_it.power_loans", Integer.class
        )).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM prod_upgrade_it.power_holds", Integer.class
        )).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM prod_upgrade_it.desk_reports", Integer.class
        )).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM prod_upgrade_it.lending_counters WHERE code = 'TQB-T4'",
                Integer.class
        )).isZero();
        Boolean upgradedConstraintValidated = jdbcTemplate.queryForObject(
                """
                SELECT c.convalidated
                FROM pg_constraint c
                JOIN pg_class t ON t.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = ?
                  AND t.relname = 'app_users'
                  AND c.conname = 'chk_app_users_auth_provider'
                """,
                Boolean.class,
                upgradeSchema
        );
        assertThat(upgradedConstraintValidated).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM " + upgradeSchema + ".rooms", Integer.class
        )).isEqualTo(310);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM " + upgradeSchema + ".building_floors", Integer.class
        )).isEqualTo(86);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT floor_count FROM " + upgradeSchema + ".buildings WHERE code = 'D6'", Integer.class
        )).isEqualTo(4);

        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
        }
    }

    @Test
    void upgradedPreV8DatabaseDoesNotOvercountAvailableBatteriesWhenActiveLoanUnitAlreadyCharging()
            throws SQLException {
        String upgradeSchema = "prod_upgrade_active_charging_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }

        Flyway preUpgrade = Flyway.configure()
                .dataSource(dataSource)
                .schemas(upgradeSchema)
                .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                .target("5")
                .load();
        preUpgrade.migrate();

        // Simulate an upgraded DB where an ACTIVE demo loan still exists (with an extension cord),
        // while its battery_unit has already moved out of LOANED into CHARGING.
        jdbcTemplate.update(
                """
                UPDATE prod_upgrade_active_charging_it.power_loans pl
                SET has_extension_cord = TRUE
                FROM prod_upgrade_active_charging_it.battery_units bu
                WHERE pl.battery_unit_id = bu.id
                  AND bu.serial_code = 'PL-TC-T1-07'
                """
        );
        jdbcTemplate.update(
                """
                UPDATE prod_upgrade_active_charging_it.battery_units
                SET status = 'CHARGING',
                    charge_percent = 50
                WHERE serial_code = 'PL-TC-T1-07'
                """
        );

        Flyway prodUpgrade = Flyway.configure()
                .dataSource(dataSource)
                .schemas(upgradeSchema)
                .locations(
                        "classpath:db/migration/schema",
                        "classpath:db/migration/seed",
                        "classpath:db/migration/prod"
                )
                .load();
        prodUpgrade.migrate();

        Map<String, Object> tcRow = jdbcTemplate.queryForMap(
                """
                SELECT lc.available_batteries,
                       lc.available_extension_cords,
                       (SELECT COUNT(*)::INT
                        FROM prod_upgrade_active_charging_it.battery_units bu
                        WHERE bu.counter_id = lc.id AND bu.status = 'AVAILABLE') AS actual_available_units
                FROM prod_upgrade_active_charging_it.lending_counters lc
                WHERE lc.code = 'TC-T1'
                """
        );
        assertThat(tcRow.get("available_batteries")).isEqualTo(5);
        assertThat(tcRow.get("actual_available_units")).isEqualTo(5);
        assertThat(tcRow.get("available_extension_cords")).isEqualTo(5);

        String tcUnitStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM prod_upgrade_active_charging_it.battery_units WHERE serial_code = 'PL-TC-T1-07'",
                String.class
        );
        assertThat(tcUnitStatus).isEqualTo("CHARGING");

        List<Map<String, Object>> mismatchedCounters = jdbcTemplate.queryForList(
                """
                SELECT lc.code,
                       lc.available_batteries,
                       COUNT(bu.id) FILTER (WHERE bu.status = 'AVAILABLE')::INT AS actual_available
                FROM prod_upgrade_active_charging_it.lending_counters lc
                LEFT JOIN prod_upgrade_active_charging_it.battery_units bu ON bu.counter_id = lc.id
                GROUP BY lc.id, lc.code, lc.available_batteries
                HAVING lc.available_batteries <> COUNT(bu.id) FILTER (WHERE bu.status = 'AVAILABLE')::INT
                """
        );
        assertThat(mismatchedCounters).isEmpty();

        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
        }
    }

    private void assertCounterStock(String code, int expectedAvail, int expectedTotal) {
        Map<String, Object> row = jdbcTemplate.queryForMap(
                "SELECT available_batteries, total_batteries FROM lending_counters WHERE code = ?",
                code
        );
        assertThat(row.get("available_batteries")).isEqualTo(expectedAvail);
        assertThat(row.get("total_batteries")).isEqualTo(expectedTotal);
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class ProdPostgresConfig {

        static final PostgreSQLContainer PROD_POSTGRES =
                new PostgreSQLContainer("postgres:18.7-alpine3.24");

        static {
            PROD_POSTGRES.start();
        }

        @Bean(destroyMethod = "")
        @ServiceConnection
        PostgreSQLContainer prodPostgresContainer() {
            return PROD_POSTGRES;
        }
    }
}
