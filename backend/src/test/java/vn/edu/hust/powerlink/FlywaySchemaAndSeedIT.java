package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.client.RestTestClient;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import({PostgresTestcontainersConfig.class, FlywaySchemaAndSeedIT.CacheSmokeConfiguration.class})
class FlywaySchemaAndSeedIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private CacheSmokeBean cacheSmokeBean;

    @Autowired
    private DataSource dataSource;

    @Test
    void healthAndActuatorReportUpAgainstPostgres187() {
        restTestClient.get().uri("/api/health")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("UP")
                .jsonPath("$.database.status").isEqualTo("UP")
                .jsonPath("$.database.engine").isEqualTo("PostgreSQL")
                .jsonPath("$.database.version").value(v ->
                        assertThat(String.valueOf(v)).contains("18.7"));

        restTestClient.get().uri("/actuator/health")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("UP");
    }

    @Test
    void flywayMigrationsSeedAll20TablesAndConsistentInventory() {
        List<String> tables = jdbcTemplate.queryForList(
                "SELECT table_name FROM information_schema.tables "
                        + "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' "
                        + "ORDER BY table_name",
                String.class
        );
        assertThat(tables).contains(
                "app_users", "buildings", "rooms", "desks", "outlet_ports", "class_shifts",
                "desk_sessions", "desk_reports", "lending_counters", "battery_units",
                "power_holds", "power_loans", "password_reset_tokens", "staff_users",
                "user_refresh_tokens", "ai_config", "ai_conversations", "ai_messages",
                "ai_usage_logs", "rtk_stats"
        );

        List<String> resetTokenColumns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'password_reset_tokens' "
                        + "ORDER BY ordinal_position",
                String.class
        );
        assertThat(resetTokenColumns).containsExactly(
                "id",
                "user_id",
                "token_hash",
                "created_at",
                "expires_at",
                "used_at",
                "attempts",
                "max_attempts"
        );

        Integer buildingCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM buildings", Integer.class);
        Integer enabledBuildingCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM buildings WHERE powerlink_enabled = TRUE", Integer.class);
        Integer shiftCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM class_shifts", Integer.class);
        Integer roomCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM rooms", Integer.class);
        Integer counterCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM lending_counters", Integer.class);

        assertThat(buildingCount).isEqualTo(14);
        assertThat(enabledBuildingCount).isEqualTo(4);
        assertThat(shiftCount).isEqualTo(5);
        assertThat(roomCount).isEqualTo(17);
        assertThat(counterCount).isEqualTo(5);

        String d9Zone = jdbcTemplate.queryForObject(
                "SELECT zone FROM buildings WHERE code = 'D9'", String.class);
        Double d9Height = jdbcTemplate.queryForObject(
                "SELECT height FROM buildings WHERE code = 'D9'", Double.class);
        assertThat(d9Zone).isEqualTo("SOUTHEAST_LECTURE");
        assertThat(d9Height).isEqualTo(5.0);

        Integer deskPortMismatches = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM desks d
                LEFT JOIN (
                    SELECT desk_id,
                           COUNT(*) AS total_cnt,
                           COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS free_cnt
                    FROM outlet_ports
                    GROUP BY desk_id
                ) p ON p.desk_id = d.id
                WHERE d.total_ports <> COALESCE(p.total_cnt, 0)
                   OR d.free_ports <> COALESCE(p.free_cnt, 0)
                """, Integer.class);
        assertThat(deskPortMismatches).isZero();

        Integer batteryMismatches = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM lending_counters lc
                LEFT JOIN (
                    SELECT counter_id,
                           COUNT(*) AS total_cnt,
                           COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS avail_cnt
                    FROM battery_units
                    GROUP BY counter_id
                ) b ON b.counter_id = lc.id
                WHERE lc.total_batteries <> COALESCE(b.total_cnt, 0)
                   OR lc.available_batteries <> COALESCE(b.avail_cnt, 0)
                """, Integer.class);
        assertThat(batteryMismatches).isZero();

        Integer d9501Maintenance = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'D9-501' AND d.status = 'MAINTENANCE'
                """, Integer.class);
        Integer d9501InUse = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'D9-501' AND d.status = 'IN_USE'
                """, Integer.class);
        Integer tqb501GroupDesks = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'TQB-501' AND d.free_ports >= 3
                """, Integer.class);
        assertThat(d9501Maintenance).isGreaterThanOrEqualTo(1);
        assertThat(d9501InUse).isGreaterThanOrEqualTo(1);
        assertThat(tqb501GroupDesks).isGreaterThanOrEqualTo(3);

        String staffHash = jdbcTemplate.queryForObject(
                "SELECT password_hash FROM staff_users WHERE username = 'counter_staff' AND active = TRUE",
                String.class
        );
        assertThat(staffHash).startsWith("$2a$");

        Integer seededAppUsers = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE enabled = TRUE "
                        + "AND username IN ('20235768', '20225678', '20219999', '20235769', "
                        + "'20215432', '20245123', 'staff_d9', 'staff_tc', 'staff_d4', "
                        + "'staff_tqb3', 'staff_tqb4', 'admin_hust', 'counter_staff')",
                Integer.class
        );
        assertThat(seededAppUsers).isEqualTo(13);

        Integer openReports = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_reports WHERE status = 'OPEN'",
                Integer.class
        );
        assertThat(openReports).isGreaterThanOrEqualTo(2);

        List<String> aiConfigColumns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'ai_config' "
                        + "ORDER BY ordinal_position",
                String.class
        );
        assertThat(aiConfigColumns).contains("orcarouter_model", "orcarouter_model_fallback");

        String orcaPrimary = jdbcTemplate.queryForObject(
                "SELECT orcarouter_model FROM ai_config WHERE id = 1",
                String.class
        );
        String orcaFallback = jdbcTemplate.queryForObject(
                "SELECT orcarouter_model_fallback FROM ai_config WHERE id = 1",
                String.class
        );
        assertThat(orcaPrimary).isEqualTo("deepseek/deepseek-v4-flash-free");
        assertThat(orcaFallback).isEqualTo("tencent/hy4-preview-free");
    }

    @Test
    void flywayTwoFolderHistoryAndConsolidatedDeltasMatchContract() {
        List<Map<String, Object>> historyRows = jdbcTemplate.queryForList(
                "SELECT version, script, success FROM flyway_schema_history ORDER BY installed_rank"
        );
        assertThat(historyRows).hasSize(8);
        assertThat(String.valueOf(historyRows.get(0).get("version"))).isEqualTo("1");
        assertThat(String.valueOf(historyRows.get(0).get("script"))).endsWith("V1__init_schema.sql");
        assertThat(historyRows.get(0).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(1).get("version"))).isEqualTo("2");
        assertThat(String.valueOf(historyRows.get(1).get("script"))).endsWith("V2__seed_initial_data.sql");
        assertThat(historyRows.get(1).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(2).get("version"))).isEqualTo("3");
        assertThat(String.valueOf(historyRows.get(2).get("script"))).endsWith("V3__hardening_constraints.sql");
        assertThat(historyRows.get(2).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(3).get("version"))).isEqualTo("5");
        assertThat(String.valueOf(historyRows.get(3).get("script"))).endsWith("V5__performance_indexes.sql");
        assertThat(historyRows.get(3).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(4).get("version"))).isEqualTo("6");
        assertThat(String.valueOf(historyRows.get(4).get("script")))
                .endsWith("V6__update_seed_staff_admin_emails.sql");
        assertThat(historyRows.get(4).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(5).get("version"))).isEqualTo("7");
        assertThat(String.valueOf(historyRows.get(5).get("script"))).endsWith("V7__r13_hardening.sql");
        assertThat(historyRows.get(5).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(6).get("version"))).isEqualTo("9");
        assertThat(String.valueOf(historyRows.get(6).get("script"))).endsWith("V9__r14_hardening.sql");
        assertThat(historyRows.get(6).get("success")).isEqualTo(Boolean.TRUE);
        assertThat(String.valueOf(historyRows.get(7).get("version"))).isEqualTo("10");
        assertThat(String.valueOf(historyRows.get(7).get("script")))
                .endsWith("V10__r14_bootstrap_and_report_hygiene.sql");
        assertThat(historyRows.get(7).get("success")).isEqualTo(Boolean.TRUE);

        Boolean walkInDefault = jdbcTemplate.queryForObject(
                "SELECT allow_walk_in_unregistered_checkout FROM lending_settings WHERE id = 1",
                Boolean.class
        );
        assertThat(walkInDefault).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT email FROM app_users WHERE username = 'admin_hust'",
                String.class
        )).isEqualTo("admin@hustpower.id.vn");

        Boolean guestChatEnabled = jdbcTemplate.queryForObject(
                "SELECT guest_chat_enabled FROM ai_config WHERE id = 1",
                Boolean.class
        );
        assertThat(guestChatEnabled).isFalse();

        Integer missingCordRecommendations = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desks "
                        + "WHERE zone = 'CENTER_NO_OUTLET' AND extension_cord_recommended = FALSE",
                Integer.class
        );
        assertThat(missingCordRecommendations).isZero();

        Integer unchargedAvailableBatteries = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM battery_units "
                        + "WHERE status = 'AVAILABLE' AND charge_percent <> 100",
                Integer.class
        );
        assertThat(unchargedAvailableBatteries).isZero();

        Integer tqbT4AvailableBatteries = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE code = 'TQB-T4'",
                Integer.class
        );
        assertThat(tqbT4AvailableBatteries).isZero();

        Integer holdCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM power_holds", Integer.class);
        Integer loanCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM power_loans", Integer.class);
        Integer reportCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM desk_reports", Integer.class);
        assertThat(holdCount).isEqualTo(3);
        assertThat(loanCount).isEqualTo(4);
        assertThat(reportCount).isEqualTo(4);
    }

    @AfterEach
    void cleanupV7UpgradeSchema() throws SQLException {
        dropV7UpgradeSchema();
    }

    @Test
    void upgradedV7ToV10RepairsStuckDesksPreservesFixturesAndBackfillsBootstrapDisabled() throws SQLException {
        String upgradeSchema = "r14_v7_upgrade_it";
        recreateV7UpgradeSchema();

        Flyway preUpgrade = Flyway.configure()
                .dataSource(dataSource)
                .schemas(upgradeSchema)
                .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                .target("7")
                .load();
        preUpgrade.migrate();

            // Simulate Round 13 V7 stuck desks from RESOLVED + KEEP, stale OPEN report, and disabled accounts.
            Long deskA2 = jdbcTemplate.queryForObject(
                    "SELECT d.id FROM r14_v7_upgrade_it.desks d "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                    Long.class
            );
            Long deskA3 = jdbcTemplate.queryForObject(
                    "SELECT d.id FROM r14_v7_upgrade_it.desks d "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D9-306' AND d.desk_code = 'A3'",
                    Long.class
            );
            Long deskA4 = jdbcTemplate.queryForObject(
                    "SELECT d.id FROM r14_v7_upgrade_it.desks d "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D9-306' AND d.desk_code = 'A4'",
                    Long.class
            );
            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.desks SET status = 'IN_USE', free_ports = 0, "
                            + "crowd_override_status = NULL, crowd_override_expires_at = NULL WHERE id = ?",
                    deskA2
            );
            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.outlet_ports SET status = 'IN_USE' WHERE desk_id = ?",
                    deskA2
            );
            jdbcTemplate.update(
                    "INSERT INTO r14_v7_upgrade_it.desk_reports "
                            + "(desk_id, student_code, reported_status, note, created_at, status, "
                            + "resolved_at, resolved_by, resolution_note) "
                            + "VALUES (?, '20235768', 'IN_USE', 'R13 phantom', NOW() - INTERVAL '3 hours', "
                            + "'RESOLVED', NOW() - INTERVAL '2 hours', 'admin_hust', 'KEEP')",
                    deskA2
            );

            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.desks SET status = 'MAINTENANCE', free_ports = 0, "
                            + "crowd_override_status = NULL, crowd_override_expires_at = NULL WHERE id = ?",
                    deskA3
            );
            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.outlet_ports SET status = 'MAINTENANCE' WHERE desk_id = ?",
                    deskA3
            );
            jdbcTemplate.update(
                    "INSERT INTO r14_v7_upgrade_it.desk_reports "
                            + "(desk_id, student_code, reported_status, note, created_at, status, "
                            + "resolved_at, resolved_by, resolution_note) "
                            + "VALUES (?, '20225678', 'MAINTENANCE', 'R13 phantom maint', NOW() - INTERVAL '3 hours', "
                            + "'RESOLVED', NOW() - INTERVAL '2 hours', 'admin_hust', 'KEEP')",
                    deskA3
            );

            jdbcTemplate.update(
                    "INSERT INTO r14_v7_upgrade_it.desk_reports "
                            + "(desk_id, student_code, reported_status, note, created_at, status) "
                            + "VALUES (?, '20219999', 'IN_USE', 'Stale open report', "
                            + "NOW() - INTERVAL '120 minutes', 'OPEN')",
                    deskA4
            );
            jdbcTemplate.update(
                    "INSERT INTO r14_v7_upgrade_it.desk_reports "
                            + "(desk_id, student_code, reported_status, note, created_at, status) "
                            + "VALUES (?, '20215432', 'MAINTENANCE', 'Stale open maint report', "
                            + "NOW() - INTERVAL '120 minutes', 'OPEN')",
                    deskA4
            );

            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.app_users SET enabled = FALSE WHERE username = '20235768'"
            );
            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.app_users "
                            + "SET password_hash = '$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G', "
                            + "enabled = FALSE WHERE username = '20225678'"
            );
            jdbcTemplate.update(
                    "UPDATE r14_v7_upgrade_it.staff_users SET active = FALSE WHERE username = 'counter_staff'"
            );

            Flyway upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .load();
            upgrade.migrate();

            List<String> deskReportCols = jdbcTemplate.queryForList(
                    "SELECT column_name FROM information_schema.columns "
                            + "WHERE table_schema = 'r14_v7_upgrade_it' AND table_name = 'desk_reports'",
                    String.class
            );
            assertThat(deskReportCols).contains("consensus_active", "expires_at");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT status FROM r14_v7_upgrade_it.desks WHERE id = ?", String.class, deskA2
            )).isEqualTo("AVAILABLE");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT free_ports FROM r14_v7_upgrade_it.desks WHERE id = ?", Integer.class, deskA2
            )).isEqualTo(2);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r14_v7_upgrade_it.outlet_ports "
                            + "WHERE desk_id = ? AND status = 'AVAILABLE'",
                    Integer.class,
                    deskA2
            )).isEqualTo(2);

            // Item 2: Admin-triaged RESOLVED + SET_MAINTENANCE desk MUST survive V7 -> V9/V10 as MAINTENANCE.
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT status FROM r14_v7_upgrade_it.desks WHERE id = ?", String.class, deskA3
            )).isEqualTo("MAINTENANCE");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT free_ports FROM r14_v7_upgrade_it.desks WHERE id = ?", Integer.class, deskA3
            )).isZero();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r14_v7_upgrade_it.outlet_ports "
                            + "WHERE desk_id = ? AND status = 'MAINTENANCE'",
                    Integer.class,
                    deskA3
            )).isEqualTo(2);

            // Preserve V2 TQB-401 IN_USE fixtures, D9-501 D7 MAINTENANCE + OPEN report, and D4-201 A1 AVAILABLE.
            Integer tqb401InUse = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r14_v7_upgrade_it.desks d "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'TQB-401' AND d.status = 'IN_USE'",
                    Integer.class
            );
            assertThat(tqb401InUse).isEqualTo(7);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT d.status FROM r14_v7_upgrade_it.desks d "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D9-501' AND d.desk_code = 'D7'",
                    String.class
            )).isEqualTo("MAINTENANCE");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT dr.status FROM r14_v7_upgrade_it.desk_reports dr "
                            + "JOIN r14_v7_upgrade_it.desks d ON d.id = dr.desk_id "
                            + "JOIN r14_v7_upgrade_it.rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D9-501' AND d.desk_code = 'D7' AND dr.student_code = '20235768'",
                    String.class
            )).isEqualTo("OPEN");

            // Item 3: ZERO OPEN reports dismissed in V10 (both stay OPEN with consensus_active=FALSE).
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT status FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20219999'",
                    String.class,
                    deskA4
            )).isEqualTo("OPEN");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT consensus_active FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20219999'",
                    Boolean.class,
                    deskA4
            )).isFalse();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT resolved_by FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20219999'",
                    String.class,
                    deskA4
            )).isNull();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT expires_at FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20219999'",
                    Object.class,
                    deskA4
            )).isNull();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT status FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20215432'",
                    String.class,
                    deskA4
            )).isEqualTo("OPEN");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT consensus_active FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20215432'",
                    Boolean.class,
                    deskA4
            )).isFalse();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT resolved_by FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20215432'",
                    String.class,
                    deskA4
            )).isNull();

            // Updated ux_desk_reports_open_desk_student allows a fresh OPEN report by same student.
            jdbcTemplate.update(
                    "INSERT INTO r14_v7_upgrade_it.desk_reports "
                            + "(desk_id, student_code, reported_status, note, created_at, status, consensus_active) "
                            + "VALUES (?, '20219999', 'AVAILABLE', 'Fresh report after V10', NOW(), 'OPEN', TRUE)",
                    deskA4
            );
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r14_v7_upgrade_it.desk_reports "
                            + "WHERE desk_id = ? AND student_code = '20219999' AND status = 'OPEN'",
                    Integer.class,
                    deskA4
            )).isEqualTo(2);

            // Backfill bootstrap_disabled ONLY for '!BOOTSTRAP_PENDING!' + disabled rows.
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT bootstrap_disabled FROM r14_v7_upgrade_it.app_users WHERE username = '20235768'",
                    Boolean.class
            )).isTrue();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT bootstrap_disabled FROM r14_v7_upgrade_it.app_users WHERE username = '20225678'",
                    Boolean.class
            )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT bootstrap_disabled FROM r14_v7_upgrade_it.staff_users WHERE username = 'counter_staff'",
                Boolean.class
        )).isTrue();
    }

    private void recreateV7UpgradeSchema() throws SQLException {
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS r14_v7_upgrade_it CASCADE");
            stmt.execute("CREATE SCHEMA r14_v7_upgrade_it");
        }
    }

    private void dropV7UpgradeSchema() throws SQLException {
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS r14_v7_upgrade_it CASCADE");
        }
    }

    @Test
    void caffeineCacheManagerSupportsSynchronousCacheableAndEvict() {
        assertThat(cacheManager.getCacheNames()).containsExactlyInAnyOrder(
                CacheNames.BUILDINGS,
                CacheNames.SHIFTS,
                CacheNames.ROOMS,
                CacheNames.COUNTERS
        );

        String first = cacheSmokeBean.loadValue("D9");
        String second = cacheSmokeBean.loadValue("D9");
        assertThat(first).isEqualTo("D9-1");
        assertThat(second).isEqualTo("D9-1");

        cacheSmokeBean.evictValue("D9");
        String third = cacheSmokeBean.loadValue("D9");
        assertThat(third).isEqualTo("D9-2");
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class CacheSmokeConfiguration {

        @Bean
        CacheSmokeBean cacheSmokeBean() {
            return new CacheSmokeBean();
        }
    }

    static class CacheSmokeBean {

        private final AtomicInteger counter = new AtomicInteger(0);

        @Cacheable(cacheNames = CacheNames.BUILDINGS, key = "#code")
        public String loadValue(String code) {
            return code + "-" + counter.incrementAndGet();
        }

        @CacheEvict(cacheNames = CacheNames.BUILDINGS, key = "#code")
        public void evictValue(String code) {
            // Evicts entry from Caffeine cache for verification.
        }
    }
}
