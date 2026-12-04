package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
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
        assertThat(historyRows).hasSize(4);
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
