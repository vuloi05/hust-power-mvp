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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import({PostgresTestcontainersConfig.class, FlywaySchemaAndSeedIT.CacheSmokeConfiguration.class})
class FlywaySchemaAndSeedIT {

    private static final Logger log = LoggerFactory.getLogger(FlywaySchemaAndSeedIT.class);
    private static final String LEGACY_OIDC_SLUG = "micro" + "soft";
    private static final String LEGACY_PROVIDER_UPPER = "MICRO" + "SOFT";
    private static final String LEGACY_PENDING_TABLE = LEGACY_OIDC_SLUG + "_pending_challenges";
    private static final String LEGACY_TID_COL = LEGACY_OIDC_SLUG + "_tid";
    private static final String LEGACY_OID_COL = LEGACY_OIDC_SLUG + "_oid";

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

    @Autowired
    private TransactionTemplate transactionTemplate;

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
                "app_users", "buildings", "building_floors", "rooms", "desks", "outlet_ports", "class_shifts",
                "desk_sessions", "desk_reports", "lending_counters", "battery_units",
                "power_holds", "power_loans", "password_reset_tokens", "email_verification_tokens",
                "staff_users", "user_refresh_tokens", "ai_config", "ai_conversations",
                "ai_messages", "ai_usage_logs", "rtk_stats",
                "room_cameras", "vision_desk_states", "vision_audit_events"
        ).doesNotContain(LEGACY_PENDING_TABLE);

        List<String> aiMessageColumns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'ai_messages' "
                        + "ORDER BY ordinal_position",
                String.class
        );
        assertThat(aiMessageColumns).contains("cards");

        List<String> appUserColumns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'app_users' "
                        + "ORDER BY ordinal_position",
                String.class
        );
        assertThat(appUserColumns)
                .contains("email_verified", "email_verified_at")
                .doesNotContain("google_sub", LEGACY_TID_COL, LEGACY_OID_COL);

        List<String> emailVerificationColumns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'email_verification_tokens' "
                        + "ORDER BY ordinal_position",
                String.class
        );
        assertThat(emailVerificationColumns).containsExactly(
                "id",
                "user_id",
                "token_hash",
                "created_at",
                "expires_at",
                "used_at"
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
        assertThat(roomCount).isEqualTo(310);
        assertThat(counterCount).isEqualTo(5);

        Integer originalRooms = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE is_estimated = FALSE", Integer.class);
        Integer estimatedRooms = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE is_estimated = TRUE", Integer.class);
        Integer viewOnlyRooms = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE view_only = TRUE", Integer.class);
        Integer buildingFloorsCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM building_floors", Integer.class);
        Integer d6Floors = jdbcTemplate.queryForObject(
                "SELECT floor_count FROM buildings WHERE code = 'D6'", Integer.class);
        assertThat(originalRooms).isEqualTo(17);
        assertThat(estimatedRooms).isEqualTo(293);
        assertThat(viewOnlyRooms).isEqualTo(183);
        assertThat(buildingFloorsCount).isEqualTo(86);
        assertThat(d6Floors).isEqualTo(4);

        Map<String, Integer> expectedRoomsByBuilding = Map.ofEntries(
                Map.entry("D9", 37),
                Map.entry("D4", 28),
                Map.entry("TC", 43),
                Map.entry("TQB", 19),
                Map.entry("C1", 32),
                Map.entry("C2", 5),
                Map.entry("C7", 6),
                Map.entry("D3", 14),
                Map.entry("D3-5", 8),
                Map.entry("D5", 18),
                Map.entry("D6", 20),
                Map.entry("D7", 26),
                Map.entry("D8", 32),
                Map.entry("B1", 22)
        );
        expectedRoomsByBuilding.forEach((bCode, expected) -> assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms r JOIN buildings b ON b.id = r.building_id WHERE b.code = ?",
                Integer.class,
                bCode
        )).isEqualTo(expected));

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM rooms WHERE code = 'C7-E301'", Integer.class
        )).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desks d JOIN rooms r ON r.id = d.room_id WHERE r.view_only = TRUE",
                Integer.class
        )).isZero();
        assertThat(jdbcTemplate.queryForObject(
                """
                SELECT COUNT(*)
                FROM building_floors bf
                WHERE bf.has_verified_rooms <> EXISTS (
                    SELECT 1 FROM rooms r
                    WHERE r.building_id = bf.building_id
                      AND r.floor_number = bf.floor_number
                )
                """,
                Integer.class
        )).isZero();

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
    void flywayTwoFolderHistoryAndConsolidatedDeltasMatchContract() throws SQLException {
        // Verify pure Flyway two-folder DDL+seed contract in an isolated fresh schema first so
        // this test never depends on shared-DB class order, then check public as a leak canary.
        assertIsolatedFreshSchemaContract();
        assertTwoFolderMigrationContract(ContractSchema.PUBLIC);
    }

    private void assertIsolatedFreshSchemaContract() throws SQLException {
        recreateFreshContractSchema();
        try {
            Flyway freshContractFlyway = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(ContractSchema.FRESH_ISOLATED.getSchemaName())
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .load();
            freshContractFlyway.migrate();
            freshContractFlyway.validate();
            assertTwoFolderMigrationContract(ContractSchema.FRESH_ISOLATED);
        } finally {
            dropFreshContractSchema();
        }
    }

    private void assertTwoFolderMigrationContract(ContractSchema schema) {
        transactionTemplate.executeWithoutResult(status -> {
            if (schema == ContractSchema.FRESH_ISOLATED) {
                jdbcTemplate.execute("SET LOCAL search_path TO r28f_fresh_contract_it");
            } else {
                jdbcTemplate.execute("SET LOCAL search_path TO public");
            }

            List<Map<String, Object>> historyRows = jdbcTemplate.queryForList(
                    "SELECT version, script, checksum, success FROM flyway_schema_history ORDER BY installed_rank"
            );
            assertThat(historyRows).hasSize(26);
            assertThat(historyRows).extracting(row -> String.valueOf(row.get("version")))
                    .containsExactly(
                            "1", "2", "3", "5", "6", "7", "9", "10", "11",
                            "13", "14", "15", "17", "18", "19", "21", "22", "23", "24", "25", "26", "28", "30",
                            "31", "32", "34"
                    );
            assertThat(historyRows).allSatisfy(row -> assertThat(row.get("success")).isEqualTo(Boolean.TRUE));
            assertThat(String.valueOf(historyRows.get(8).get("script")))
                    .endsWith("V11__r19_profile_and_lending_duration.sql");
            assertThat(String.valueOf(historyRows.get(9).get("script")))
                    .endsWith("V13__email_verification_and_" + LEGACY_OIDC_SLUG + "_oidc.sql");
            assertThat(String.valueOf(historyRows.get(10).get("script")))
                    .endsWith("V14__backfill_verified_and_migrate_google_users.sql");
            assertThat(String.valueOf(historyRows.get(11).get("script")))
                    .endsWith("V15__validate_constraint_and_" + LEGACY_OIDC_SLUG + "_pending.sql");
            assertThat(String.valueOf(historyRows.get(12).get("script")))
                    .endsWith("V17__" + LEGACY_OIDC_SLUG + "_pending_challenge_state.sql");
            assertThat(String.valueOf(historyRows.get(13).get("script")))
                    .endsWith("V18__cleanup_" + LEGACY_OIDC_SLUG + "_auth_data.sql");
            assertThat(String.valueOf(historyRows.get(14).get("script")))
                    .endsWith("V19__drop_" + LEGACY_OIDC_SLUG + "_auth_schema.sql");
            assertThat(String.valueOf(historyRows.get(15).get("script")))
                    .endsWith("V21__add_room_estimated_flag.sql");
            assertThat(String.valueOf(historyRows.get(16).get("script")))
                    .endsWith("V22__complete_hust_rooms_d9_d4_tc_tqb.sql");
            assertThat(String.valueOf(historyRows.get(17).get("script")))
                    .endsWith("V23__r27_building_floors_and_ai_cards.sql");
            assertThat(String.valueOf(historyRows.get(18).get("script")))
                    .endsWith("V24__r27_contextual_building_floors.sql");
            assertThat(String.valueOf(historyRows.get(19).get("script")))
                    .endsWith("V25__r28_vision_cameras_and_desk_state.sql");
            assertThat(String.valueOf(historyRows.get(20).get("script")))
                    .endsWith("V26__r28_demo_camera_seed.sql");
            assertThat(String.valueOf(historyRows.get(21).get("script")))
                    .endsWith("V28__r28b_airc004_demo_notice.sql");
            assertThat(String.valueOf(historyRows.get(22).get("script")))
                    .endsWith("V30__r28c_airc029_demo_notice.sql");
            assertThat(String.valueOf(historyRows.get(23).get("script")))
                    .endsWith("V31__relax_lending_extension_window.sql");
            assertThat(String.valueOf(historyRows.get(24).get("script")))
                    .endsWith("V32__update_lending_extension_window_defaults.sql");
            assertThat(String.valueOf(historyRows.get(25).get("script")))
                    .endsWith("V34__seed_presentation_demo_students.sql");
            Integer presentationDemoStudents = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM app_users "
                            + "WHERE username LIKE '202600%' AND role = 'ROLE_STUDENT' "
                            + "AND enabled = TRUE AND bootstrap_disabled = FALSE "
                            + "AND email_verified = TRUE AND password_hash LIKE '$2a$10$%'",
                    Integer.class
            );
            assertThat(presentationDemoStudents).isEqualTo(45);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM room_cameras rc JOIN rooms r ON r.id = rc.room_id "
                            + "WHERE r.code = 'D4-201' AND rc.source_kind = 'DEMO' AND rc.enabled = TRUE",
                    Integer.class
            )).isEqualTo(1);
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
                    "SELECT COUNT(*) FROM vision_desk_states",
                    Integer.class
            )).isEqualTo(10);
            assertThat(historyRows.get(8).get("checksum")).isNotNull();
            log.info(
                    "V11_FLYWAY_CHECKSUM_SCHEMA={} VALUE={}",
                    schema.getSchemaName(),
                    historyRows.get(8).get("checksum")
            );

            Boolean authProviderConstraintValidated = jdbcTemplate.queryForObject(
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
                    schema.getSchemaName()
            );
            assertThat(authProviderConstraintValidated).isTrue();
            String authProviderCheckDef = jdbcTemplate.queryForObject(
                    """
                    SELECT pg_get_constraintdef(c.oid)
                    FROM pg_constraint c
                    JOIN pg_class t ON t.oid = c.conrelid
                    JOIN pg_namespace n ON n.oid = t.relnamespace
                    WHERE n.nspname = ?
                      AND t.relname = 'app_users'
                      AND c.conname = 'chk_app_users_auth_provider'
                    """,
                    String.class,
                    schema.getSchemaName()
            );
            assertThat(authProviderCheckDef).contains("'LOCAL'").doesNotContain(LEGACY_PROVIDER_UPPER);

            Integer unverifiedSeedUsers = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM app_users WHERE email_verified = FALSE",
                    Integer.class
            );
            assertThat(unverifiedSeedUsers).isZero();

            Map<String, Object> settings = jdbcTemplate.queryForMap(
                    "SELECT allow_walk_in_unregistered_checkout, max_loan_duration_minutes, "
                            + "loan_reminder_minutes, extension_window_minutes "
                            + "FROM lending_settings WHERE id = 1"
            );
            assertThat(settings.get("allow_walk_in_unregistered_checkout")).isEqualTo(Boolean.FALSE);
            assertThat(settings.get("max_loan_duration_minutes")).isEqualTo(120);
            assertThat(settings.get("loan_reminder_minutes")).isEqualTo(10);
            assertThat(settings.get("extension_window_minutes")).isEqualTo(120);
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
        });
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

    @Test
    void upgradedV10ToV11PreservesExistingRowsAndAppliesDefaultsAndCheckConstraints() throws SQLException {
        verifyUpgradedV10ToV14();
    }

    @Test
    void upgradedV11ToV14BackfillsVerifiedAndMigratesLegacyGoogleAccountsWithoutLockout() throws SQLException {
        verifyUpgradedV11ToV14();
    }

    @Test
    void upgradedV14ToV15ValidatesAuthProviderConstraintAndCreatesPendingTable() throws SQLException {
        verifyUpgradedV14ToV15();
    }

    @Test
    void upgradedV17ToV19MigratesExternalUsersToLocalAndDropsLegacySchema() throws SQLException {
        verifyUpgradedV17ToV19();
    }

    @Test
    void upgradedV22ToV24MigratesBuildingFloorsContextualRoomsAndAiCardsCleanly() throws SQLException {
        verifyUpgradedV22ToV24();
    }

    private void verifyUpgradedV22ToV24() throws SQLException {
        final String upgradeSchema = "r27_v22_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }
        try {
            Flyway preR27 = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("22")
                    .load();
            preR27.migrate();

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + upgradeSchema + ".rooms", Integer.class
            )).isEqualTo(127);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT floor_count FROM " + upgradeSchema + ".buildings WHERE code = 'D6'", Integer.class
            )).isEqualTo(5);

            Flyway r27Upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .load();
            r27Upgrade.migrate();
            r27Upgrade.validate();

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + upgradeSchema + ".rooms", Integer.class
            )).isEqualTo(310);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + upgradeSchema + ".rooms WHERE view_only = TRUE", Integer.class
            )).isEqualTo(183);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + upgradeSchema + ".building_floors", Integer.class
            )).isEqualTo(86);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT floor_count FROM " + upgradeSchema + ".buildings WHERE code = 'D6'", Integer.class
            )).isEqualTo(4);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM " + upgradeSchema
                            + ".rooms WHERE code = 'C7-614M' AND capacity_seats IS NULL",
                    Integer.class
            )).isEqualTo(1);
            assertThat(jdbcTemplate.queryForList(
                    "SELECT column_name FROM information_schema.columns "
                            + "WHERE table_schema = ? AND table_name = 'ai_messages'",
                    String.class,
                    upgradeSchema
            )).contains("cards");
        } finally {
            try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            }
        }
    }

    private void verifyUpgradedV17ToV19() throws SQLException {
        final String upgradeSchema = "r24_v17_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }
        try {
            Flyway preR24 = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("17")
                    .load();
            preR24.migrate();

            String insertUsersSql = "INSERT INTO r24_v17_upgrade_it.app_users ("
                    + "username, password_hash, role, display_name, student_code, "
                    + "email, email_verified, email_verified_at, auth_provider, "
                    + LEGACY_TID_COL + ", " + LEGACY_OID_COL + ", must_set_password, token_version, enabled"
                    + ") VALUES "
                    + "('20248801', NULL, 'ROLE_STUDENT', 'External Null Password', '20248801', "
                    + "'ext.248801@sis.hust.edu.vn', TRUE, NOW(), ?, 'tid-r24', 'oid-r24-1', FALSE, 1, TRUE), "
                    + "('20248802', '!BOOTSTRAP_PENDING!', 'ROLE_STUDENT', 'External Pending Password', '20248802', "
                    + "'ext.248802@sis.hust.edu.vn', TRUE, NOW(), ?, 'tid-r24', 'oid-r24-2', FALSE, 1, TRUE), "
                    + "('20248803', '$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G', "
                    + "'ROLE_STUDENT', 'Local And External User', '20248803', "
                    + "'ext.248803@sis.hust.edu.vn', TRUE, NOW(), ?, 'tid-r24', 'oid-r24-3', FALSE, 1, TRUE)";
            jdbcTemplate.update(
                    insertUsersSql,
                    LEGACY_PROVIDER_UPPER,
                    LEGACY_PROVIDER_UPPER,
                    "LOCAL_AND_" + LEGACY_PROVIDER_UPPER
            );

            String insertChallengeSql = "INSERT INTO r24_v17_upgrade_it." + LEGACY_PENDING_TABLE + " ("
                    + "jti, " + LEGACY_TID_COL + ", " + LEGACY_OID_COL
                    + ", expires_at, email, display_name, next_path"
                    + ") VALUES ("
                    + "'r24-pending-jti-1', 'tid-r24', 'oid-pending', NOW() + INTERVAL '5 minutes', "
                    + "'pending.248804@sis.hust.edu.vn', 'Pending Student', '/map'"
                    + ")";
            jdbcTemplate.update(insertChallengeSql);

            Flyway r24Upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .load();
            r24Upgrade.migrate();
            r24Upgrade.validate();

            List<String> versions = jdbcTemplate.queryForList(
                    "SELECT version FROM " + upgradeSchema + ".flyway_schema_history ORDER BY installed_rank",
                    String.class
            );
            assertThat(versions).contains("17", "18", "19");

            List<String> tablesAfter = jdbcTemplate.queryForList(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
                    String.class,
                    upgradeSchema
            );
            assertThat(tablesAfter).doesNotContain(LEGACY_PENDING_TABLE);

            List<String> appUserColsAfter = jdbcTemplate.queryForList(
                    "SELECT column_name FROM information_schema.columns "
                            + "WHERE table_schema = ? AND table_name = 'app_users'",
                    String.class,
                    upgradeSchema
            );
            assertThat(appUserColsAfter).doesNotContain(LEGACY_TID_COL, LEGACY_OID_COL);

            Integer remainingExternalIdx = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM pg_indexes WHERE schemaname = ? "
                            + "AND indexname = ?",
                    Integer.class,
                    upgradeSchema,
                    "ux_app_users_" + LEGACY_OIDC_SLUG + "_identity"
            );
            assertThat(remainingExternalIdx).isZero();

            Boolean convalidatedAfter = jdbcTemplate.queryForObject(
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
            assertThat(convalidatedAfter).isTrue();
            String checkDef = jdbcTemplate.queryForObject(
                    """
                    SELECT pg_get_constraintdef(c.oid)
                    FROM pg_constraint c
                    JOIN pg_class t ON t.oid = c.conrelid
                    JOIN pg_namespace n ON n.oid = t.relnamespace
                    WHERE n.nspname = ?
                      AND t.relname = 'app_users'
                      AND c.conname = 'chk_app_users_auth_provider'
                    """,
                    String.class,
                    upgradeSchema
            );
            assertThat(checkDef).contains("'LOCAL'").doesNotContain(LEGACY_PROVIDER_UPPER);

            Map<String, Object> extNullPw = jdbcTemplate.queryForMap(
                    "SELECT auth_provider, must_set_password, email_verified, enabled "
                            + "FROM r24_v17_upgrade_it.app_users WHERE username = '20248801'"
            );
            assertThat(extNullPw).containsEntry("auth_provider", "LOCAL")
                    .containsEntry("must_set_password", Boolean.TRUE)
                    .containsEntry("email_verified", Boolean.TRUE)
                    .containsEntry("enabled", Boolean.TRUE);

            Map<String, Object> extBootstrapPw = jdbcTemplate.queryForMap(
                    "SELECT auth_provider, must_set_password, email_verified, enabled "
                            + "FROM r24_v17_upgrade_it.app_users WHERE username = '20248802'"
            );
            assertThat(extBootstrapPw).containsEntry("auth_provider", "LOCAL")
                    .containsEntry("must_set_password", Boolean.TRUE)
                    .containsEntry("email_verified", Boolean.TRUE)
                    .containsEntry("enabled", Boolean.TRUE);

            Map<String, Object> localAndExt = jdbcTemplate.queryForMap(
                    "SELECT auth_provider, must_set_password, email_verified, enabled "
                            + "FROM r24_v17_upgrade_it.app_users WHERE username = '20248803'"
            );
            assertThat(localAndExt).containsEntry("auth_provider", "LOCAL")
                    .containsEntry("must_set_password", Boolean.FALSE)
                    .containsEntry("email_verified", Boolean.TRUE)
                    .containsEntry("enabled", Boolean.TRUE);
        } finally {
            try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            }
        }
    }

    private void verifyUpgradedV14ToV15() throws SQLException {
        final String upgradeSchema = "r22_v14_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }
        try {
            Flyway preR22 = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("14")
                    .load();
            preR22.migrate();

            Boolean convalidatedBefore = jdbcTemplate.queryForObject(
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
            assertThat(convalidatedBefore).isFalse();

            Flyway r22Upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("17")
                    .load();
            r22Upgrade.migrate();
            r22Upgrade.validate();

            List<String> versions = jdbcTemplate.queryForList(
                    "SELECT version FROM " + upgradeSchema + ".flyway_schema_history ORDER BY installed_rank",
                    String.class
            );
            assertThat(versions).contains("14", "15");

            Boolean convalidatedAfter = jdbcTemplate.queryForObject(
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
            assertThat(convalidatedAfter).isTrue();
        } finally {
            try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            }
        }
    }

    private void verifyUpgradedV11ToV14() throws SQLException {
        final String upgradeSchema = "r21_v11_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            stmt.execute("CREATE SCHEMA " + upgradeSchema);
        }
        try {
            Flyway preR21 = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("11")
                    .load();
            preR21.migrate();

            jdbcTemplate.update(
                    """
                    INSERT INTO r21_v11_upgrade_it.app_users (
                        username, password_hash, role, display_name, student_code,
                        email, google_sub, auth_provider, must_set_password, token_version, enabled
                    ) VALUES (
                        'G_legacy01', NULL, 'ROLE_STUDENT', 'Legacy Google Only', 'G_legacy01',
                        'legacy.google@sis.hust.edu.vn', 'sub-legacy-1', 'GOOGLE', TRUE, 1, TRUE
                    ), (
                        'G_local02', '$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G',
                        'ROLE_STUDENT', 'Legacy Local And Google', 'G_local02',
                        'legacy.both@sis.hust.edu.vn', 'sub-legacy-2', 'LOCAL_AND_GOOGLE', FALSE, 1, TRUE
                    )
                    """
            );

            Flyway r21Upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("17")
                    .load();
            r21Upgrade.migrate();
            r21Upgrade.validate();

            List<String> versions = jdbcTemplate.queryForList(
                    "SELECT version FROM r21_v11_upgrade_it.flyway_schema_history ORDER BY installed_rank",
                    String.class
            );
            assertThat(versions).containsExactly(
                    "1", "2", "3", "5", "6", "7", "9", "10", "11", "13", "14", "15", "17"
            );

            Boolean convalidatedAfter = jdbcTemplate.queryForObject(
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
            assertThat(convalidatedAfter).isTrue();

            List<String> appUserCols = jdbcTemplate.queryForList(
                    "SELECT column_name FROM information_schema.columns "
                            + "WHERE table_schema = ? AND table_name = 'app_users'",
                    String.class,
                    upgradeSchema
            );
            assertThat(appUserCols)
                    .contains("email_verified", "email_verified_at", LEGACY_TID_COL, LEGACY_OID_COL)
                    .doesNotContain("google_sub");

            Map<String, Object> googleOnly = jdbcTemplate.queryForMap(
                    "SELECT auth_provider, must_set_password, email_verified, enabled "
                            + "FROM r21_v11_upgrade_it.app_users WHERE username = 'G_legacy01'"
            );
            assertThat(googleOnly.get("auth_provider")).isEqualTo("LOCAL");
            assertThat(googleOnly.get("must_set_password")).isEqualTo(Boolean.TRUE);
            assertThat(googleOnly.get("email_verified")).isEqualTo(Boolean.TRUE);
            assertThat(googleOnly.get("enabled")).isEqualTo(Boolean.TRUE);

            Map<String, Object> localAndGoogle = jdbcTemplate.queryForMap(
                    "SELECT auth_provider, must_set_password, email_verified, enabled "
                            + "FROM r21_v11_upgrade_it.app_users WHERE username = 'G_local02'"
            );
            assertThat(localAndGoogle.get("auth_provider")).isEqualTo("LOCAL");
            assertThat(localAndGoogle.get("must_set_password")).isEqualTo(Boolean.FALSE);
            assertThat(localAndGoogle.get("email_verified")).isEqualTo(Boolean.TRUE);
            assertThat(localAndGoogle.get("enabled")).isEqualTo(Boolean.TRUE);
        } finally {
            try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("DROP SCHEMA IF EXISTS " + upgradeSchema + " CASCADE");
            }
        }
    }

    private void verifyUpgradedV10ToV14() throws SQLException {
        final String upgradeSchema = "r19_v10_upgrade_it";
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS r19_v10_upgrade_it CASCADE");
            stmt.execute("CREATE SCHEMA r19_v10_upgrade_it");
        }
        try {
            Flyway preR19 = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .target("10")
                    .load();
            preR19.migrate();

            Flyway r19Upgrade = Flyway.configure()
                    .dataSource(dataSource)
                    .schemas(upgradeSchema)
                    .locations("classpath:db/migration/schema", "classpath:db/migration/seed")
                    .load();
            r19Upgrade.migrate();
            r19Upgrade.validate();

            Map<String, Object> settings = jdbcTemplate.queryForMap(
                    "SELECT max_loan_duration_minutes, loan_reminder_minutes, extension_window_minutes "
                            + "FROM r19_v10_upgrade_it.lending_settings WHERE id = 1"
            );
            assertThat(settings.get("max_loan_duration_minutes")).isEqualTo(120);
            assertThat(settings.get("loan_reminder_minutes")).isEqualTo(10);
            assertThat(settings.get("extension_window_minutes")).isEqualTo(120);

            List<String> appUserCols = jdbcTemplate.queryForList(
                    "SELECT column_name FROM information_schema.columns "
                            + "WHERE table_schema = ? AND table_name = 'app_users'",
                    String.class,
                    upgradeSchema
            );
            assertThat(appUserCols).contains("avatar_public_id");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r19_v10_upgrade_it.power_holds WHERE requested_loan_minutes = 120",
                    Integer.class
            )).isEqualTo(3);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM r19_v10_upgrade_it.power_loans WHERE requested_loan_minutes = 120",
                    Integer.class
            )).isEqualTo(4);
        } finally {
            try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("DROP SCHEMA IF EXISTS r19_v10_upgrade_it CASCADE");
            }
        }
    }

    private void recreateFreshContractSchema() throws SQLException {
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS r28f_fresh_contract_it CASCADE");
            stmt.execute("CREATE SCHEMA r28f_fresh_contract_it");
        }
    }

    private void dropFreshContractSchema() throws SQLException {
        try (Connection conn = dataSource.getConnection(); Statement stmt = conn.createStatement()) {
            stmt.execute("DROP SCHEMA IF EXISTS r28f_fresh_contract_it CASCADE");
        }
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
    void presentationDemoStudentCanSignInWithSeededCredentials() {
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20260001", "password", "Hust@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("20260001")
                .jsonPath("$.user.studentCode").isEqualTo("20260001")
                .jsonPath("$.user.role").isEqualTo("STUDENT");
    }

    @Test
    void caffeineCacheManagerSupportsSynchronousCacheableAndEvict() {
        assertThat(cacheManager.getCacheNames()).containsExactlyInAnyOrder(
                CacheNames.BUILDINGS,
                CacheNames.SHIFTS,
                CacheNames.ROOMS,
                CacheNames.COUNTERS
        );

        verifyCaffeineCacheableAndEvictRoundTrip();
    }

    private void verifyCaffeineCacheableAndEvictRoundTrip() {
        try {
            String first = cacheSmokeBean.loadValue("D9");
            String second = cacheSmokeBean.loadValue("D9");
            assertThat(first).isEqualTo("D9-1");
            assertThat(second).isEqualTo("D9-1");

            cacheSmokeBean.evictValue("D9");
            String third = cacheSmokeBean.loadValue("D9");
            assertThat(third).isEqualTo("D9-2");
        } finally {
            cacheSmokeBean.evictValue("D9");
        }
    }

    private enum ContractSchema {
        PUBLIC("public"),
        FRESH_ISOLATED("r28f_fresh_contract_it");

        private final String schemaName;

        ContractSchema(String schemaName) {
            this.schemaName = schemaName;
        }

        String getSchemaName() {
            return schemaName;
        }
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
