package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.scheduler.DeskAutoResetSweeper;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.scheduler.enabled=false")
class ExplainAnalyzeR11IT {

    private static final Logger log = LoggerFactory.getLogger(ExplainAnalyzeR11IT.class);

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private DeskAutoResetSweeper deskAutoResetSweeper;

    @Autowired
    private CacheManager cacheManager;

    @AfterEach
    void cleanupSyntheticRows() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '2029%'");
        jdbcTemplate.update("DELETE FROM battery_units WHERE serial_code LIKE 'PL-R11-%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '2029%'");
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code LIKE '2029%'");
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'AVAILABLE',
                    free_ports = d.total_ports,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL
                FROM rooms r
                WHERE d.room_id = r.id
                  AND r.code = 'D9-306'
                  AND d.has_outlet = TRUE
                """);
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = 'AVAILABLE'
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code = 'D9-306'
                """);
        clearCache(CacheNames.BUILDINGS);
        clearCache(CacheNames.ROOMS);
    }

    @Test
    void verifiesV5IndexesExistAndOptimizedPlansUseCoveringAndPartialIndexes() {
        List<String> v5Indexes = jdbcTemplate.queryForList(
                """
                SELECT indexname
                FROM pg_indexes
                WHERE schemaname = 'public'
                  AND indexname IN (
                      'idx_outlet_ports_desk_cover',
                      'idx_power_loans_active_counter_checkout',
                      'idx_power_holds_active_qr_lower'
                  )
                ORDER BY indexname
                """,
                String.class
        );
        assertThat(v5Indexes).containsExactly(
                "idx_outlet_ports_desk_cover",
                "idx_power_holds_active_qr_lower",
                "idx_power_loans_active_counter_checkout"
        );

        Long counterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        Long otherCounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'TC-T1'", Long.class
        );
        Long d9501RoomId = jdbcTemplate.queryForObject(
                "SELECT id FROM rooms WHERE code = 'D9-501'", Long.class
        );
        Long deskId = jdbcTemplate.queryForObject(
                "SELECT id FROM desks WHERE room_id = ? AND has_outlet = TRUE ORDER BY id ASC LIMIT 1",
                Long.class,
                d9501RoomId
        );
        Long buildingId = jdbcTemplate.queryForObject(
                "SELECT id FROM buildings WHERE code = 'D9'", Long.class
        );

        // Seed realistic multi-counter scale so selective partial index beats full active-loan Merge Join.
        jdbcTemplate.update("""
                INSERT INTO battery_units (counter_id, serial_code, charge_percent, status)
                SELECT CASE WHEN g <= 5 THEN ? ELSE ? END,
                       'PL-R11-' || LPAD(g::TEXT, 3, '0'),
                       100,
                       'LOANED'
                FROM generate_series(1, 120) AS g
                """, counterId, otherCounterId);

        jdbcTemplate.update("""
                INSERT INTO power_holds (
                    counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
                    status, held_at, expires_at
                )
                SELECT ?,
                       '2029' || LPAD(g::TEXT, 4, '0'),
                       'PL-R11-' || LPAD(g::TEXT, 4, '0'),
                       'powerlink://hold/PL-R11-' || LPAD(g::TEXT, 4, '0') || '/2029' || LPAD(g::TEXT, 4, '0'),
                       FALSE,
                       CASE WHEN g = 1 THEN 'HELD' ELSE 'EXPIRED' END,
                       NOW() - (g || ' minutes')::INTERVAL,
                       NOW() + INTERVAL '5 minutes'
                FROM generate_series(1, 80) AS g
                """, counterId);

        jdbcTemplate.update("""
                INSERT INTO power_loans (
                    counter_id, battery_unit_id, hold_id, student_code, has_extension_cord,
                    status, checked_out_at, due_at, returned_at, extension_count, max_extensions
                )
                SELECT CASE WHEN g <= 5 OR (g > 120 AND g % 5 = 0) THEN ? ELSE ? END,
                       CASE
                           WHEN g <= 120 THEN (
                               SELECT id FROM battery_units
                               WHERE serial_code = 'PL-R11-' || LPAD(g::TEXT, 3, '0')
                           )
                           ELSE (SELECT id FROM battery_units WHERE serial_code = 'PL-R11-001')
                       END,
                       NULL,
                       '2029' || LPAD((g + 100)::TEXT, 4, '0'),
                       FALSE,
                       CASE WHEN g <= 120 THEN 'ACTIVE' ELSE 'RETURNED' END,
                       NOW() - (g || ' minutes')::INTERVAL,
                       NOW() + INTERVAL '2 hours',
                       CASE WHEN g <= 120 THEN NULL ELSE NOW() - ((g - 1) || ' minutes')::INTERVAL END,
                       0,
                       2
                FROM generate_series(1, 300) AS g
                """, counterId, otherCounterId);

        jdbcTemplate.execute(
                "VACUUM ANALYZE outlet_ports, desks, rooms, power_loans, power_holds, battery_units, lending_counters"
        );

        transactionTemplate.executeWithoutResult(_ -> {
            String overviewPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    WITH buildings_agg AS (
                        SELECT COUNT(*) AS total_buildings,
                               COUNT(*) FILTER (WHERE powerlink_enabled = TRUE) AS enabled_buildings
                        FROM buildings
                    ),
                    desks_agg AS (
                        SELECT COUNT(*) AS total_desks,
                               COUNT(*) FILTER (WHERE has_outlet = TRUE) AS desks_with_outlets,
                               COALESCE(SUM(total_ports), 0) AS total_outlet_ports,
                               COALESCE(SUM(CASE
                                   WHEN has_outlet = TRUE AND status IN ('AVAILABLE', 'IN_USE')
                                   THEN free_ports ELSE 0 END), 0) AS free_outlet_ports,
                               COUNT(*) FILTER (WHERE status = 'MAINTENANCE') AS maintenance_desks_count
                        FROM desks
                    ),
                    counters_agg AS (
                        SELECT COALESCE(SUM(total_batteries), 0) AS total_batteries,
                               COALESCE(SUM(available_batteries), 0) AS available_batteries,
                               COALESCE(SUM(total_extension_cords), 0) AS total_extension_cords,
                               COALESCE(SUM(available_extension_cords), 0) AS available_extension_cords
                        FROM lending_counters
                    ),
                    loans_agg AS (
                        SELECT COUNT(*) AS active_loans,
                               COUNT(*) FILTER (WHERE status = 'OVERDUE') AS overdue_loans
                        FROM power_loans
                        WHERE status IN ('ACTIVE', 'OVERDUE')
                    ),
                    sessions_agg AS (
                        SELECT COUNT(*) AS active_desk_sessions
                        FROM desk_sessions
                        WHERE status = 'ACTIVE'
                    ),
                    holds_agg AS (
                        SELECT COUNT(*) AS active_holds
                        FROM power_holds
                        WHERE status = 'HELD'
                    ),
                    reports_agg AS (
                        SELECT COUNT(*) AS open_reports_count
                        FROM desk_reports
                        WHERE status = 'OPEN'
                    )
                    SELECT ba.total_buildings, ba.enabled_buildings, da.total_desks,
                           da.desks_with_outlets, da.total_outlet_ports, da.free_outlet_ports,
                           da.maintenance_desks_count, sa.active_desk_sessions, ha.active_holds,
                           la.active_loans, la.overdue_loans, ra.open_reports_count,
                           ca.total_batteries, ca.available_batteries,
                           ca.total_extension_cords, ca.available_extension_cords
                    FROM buildings_agg ba
                    CROSS JOIN desks_agg da
                    CROSS JOIN counters_agg ca
                    CROSS JOIN loans_agg la
                    CROSS JOIN sessions_agg sa
                    CROSS JOIN holds_agg ha
                    CROSS JOIN reports_agg ra
                    """);
            log.info("R11 EXPLAIN OVERVIEW_SQL:\n{}", overviewPlan);
            assertThat(overviewPlan).contains("Execution Time");

            String roomSummaryPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT r.code, COALESCE(ds.total_desks, 0) AS total_desks, ot.outlet_types
                    FROM rooms r
                    JOIN buildings b ON b.id = r.building_id
                    LEFT JOIN (
                        SELECT d.room_id, COUNT(*) AS total_desks
                        FROM desks d
                        JOIN rooms r0 ON r0.id = d.room_id
                        JOIN buildings b0 ON b0.id = r0.building_id
                        WHERE b0.powerlink_enabled = TRUE
                          AND r0.building_id = __BUILDING_ID__
                        GROUP BY d.room_id
                    ) ds ON ds.room_id = r.id
                    LEFT JOIN (
                        SELECT d.room_id,
                               ARRAY_AGG(DISTINCT op.outlet_type ORDER BY op.outlet_type) AS outlet_types
                        FROM desks d
                        JOIN rooms r0 ON r0.id = d.room_id
                        JOIN buildings b0 ON b0.id = r0.building_id
                        JOIN outlet_ports op ON op.desk_id = d.id
                        WHERE b0.powerlink_enabled = TRUE
                          AND r0.building_id = __BUILDING_ID__
                        GROUP BY d.room_id
                    ) ot ON ot.room_id = r.id
                    WHERE b.powerlink_enabled = TRUE
                      AND r.building_id = __BUILDING_ID__
                    """.replace("__BUILDING_ID__", String.valueOf(buildingId)));
            log.info("R11 EXPLAIN findRoomSummaries:\n{}", roomSummaryPlan);
            assertThat(roomSummaryPlan)
                    .contains("HashAggregate")
                    .contains("rows=37.00");

            jdbcTemplate.execute("SET LOCAL enable_seqscan = off");

            String portsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT op.id, op.desk_id, op.port_index, op.outlet_type, op.status
                    FROM outlet_ports op
                    JOIN desks d ON d.id = op.desk_id
                    WHERE d.room_id = (SELECT id FROM rooms WHERE code = 'D9-501')
                    ORDER BY op.desk_id ASC, op.port_index ASC
                    """);
            log.info("R11 EXPLAIN FIND_PORTS_BY_ROOM_SQL (D9-501):\n{}", portsPlan);
            assertThat(portsPlan)
                    .doesNotContain("Seq Scan on outlet_ports")
                    .containsAnyOf("idx_outlet_ports_desk_cover", "ux_outlet_ports_desk_idx");

            String deskPortsPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT op.id, op.desk_id, op.port_index, op.outlet_type, op.status
                    FROM outlet_ports op
                    WHERE op.desk_id = __DESK_ID__
                    ORDER BY op.port_index ASC
                    """.replace("__DESK_ID__", String.valueOf(deskId)));
            log.info("R11 EXPLAIN FIND_PORTS_BY_DESK_SQL:\n{}", deskPortsPlan);
            assertThat(deskPortsPlan)
                    .contains("Index Only Scan using idx_outlet_ports_desk_cover")
                    .contains("Heap Fetches: 0");

            String staffLoansPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT pl.id AS loan_id, pl.student_code, lc.code AS counter_code,
                           bu.serial_code AS battery_serial, pl.status, pl.checked_out_at
                    FROM power_loans pl
                    JOIN lending_counters lc ON lc.id = pl.counter_id
                    JOIN battery_units bu ON bu.id = pl.battery_unit_id
                    WHERE pl.counter_id = __COUNTER_ID__
                      AND pl.status IN ('ACTIVE', 'OVERDUE')
                    ORDER BY pl.checked_out_at DESC, pl.id DESC
                    """.replace("__COUNTER_ID__", String.valueOf(counterId)));
            log.info("R11 EXPLAIN findStaffLoans:\n{}", staffLoansPlan);
            assertThat(staffLoansPlan).contains("idx_power_loans_active_counter_checkout");

            String activeHoldQrPlan = explain("""
                    EXPLAIN (ANALYZE, BUFFERS)
                    SELECT id, student_code
                    FROM power_holds
                    WHERE status = 'HELD'
                      AND LOWER(qr_payload) = LOWER('powerlink://hold/PL-R11-0001/20290001')
                    """);
            log.info("R11 EXPLAIN activeHoldQr:\n{}", activeHoldQrPlan);
            assertThat(activeHoldQrPlan).contains("idx_power_holds_active_qr_lower");
        });
    }

    @Test
    void batchDeskAutoResetSweeperHonorsPerDeskPortCountCapAcrossMultipleDesks() {
        Long deskA1 = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A1'",
                Long.class
        );
        Long deskA2 = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );
        Long shiftId = jdbcTemplate.queryForObject("SELECT id FROM class_shifts WHERE code = 'CA_1'", Long.class);

        // Occupy both ports on A1 (one expired session of 1 port + one non-expired session of 1 port) and 1 port on A2.
        jdbcTemplate.update(
                "UPDATE desks SET free_ports = 0, status = 'IN_USE' WHERE id = ?",
                deskA1
        );
        jdbcTemplate.update(
                "UPDATE outlet_ports SET status = 'IN_USE' WHERE desk_id = ?",
                deskA1
        );
        jdbcTemplate.update(
                "UPDATE desks SET free_ports = free_ports - 1 WHERE id = ?",
                deskA2
        );
        jdbcTemplate.update("""
                UPDATE outlet_ports
                SET status = 'IN_USE'
                WHERE id = (
                    SELECT id FROM outlet_ports
                    WHERE desk_id = ? AND status = 'AVAILABLE'
                    ORDER BY port_index ASC
                    LIMIT 1
                )
                """, deskA2);

        jdbcTemplate.update("""
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES
                    (?, '20297001', ?, 1, 'ACTIVE', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '5 minutes'),
                    (?, '20297002', ?, 1, 'ACTIVE', NOW() - INTERVAL '10 minutes', NOW() + INTERVAL '1 hour'),
                    (?, '20297003', ?, 1, 'ACTIVE', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '4 minutes')
                """, deskA1, shiftId, deskA1, shiftId, deskA2, shiftId);

        int swept = deskAutoResetSweeper.sweepOnce();
        assertThat(swept).isEqualTo(2);

        // Desk A1 must keep 1 IN_USE port for the active occupant 20297002 and release only 1 port.
        Integer a1FreePorts = jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, deskA1
        );
        Integer a1InUsePorts = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM outlet_ports WHERE desk_id = ? AND status = 'IN_USE'",
                Integer.class,
                deskA1
        );
        assertThat(a1FreePorts).isEqualTo(1);
        assertThat(a1InUsePorts).isEqualTo(1);

        // Desk A2 must have all ports AVAILABLE again.
        Integer a2InUsePorts = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM outlet_ports WHERE desk_id = ? AND status = 'IN_USE'",
                Integer.class,
                deskA2
        );
        assertThat(a2InUsePorts).isZero();
    }

    private String explain(String query) {
        List<String> lines = jdbcTemplate.queryForList(query, String.class);
        return String.join("\n", lines);
    }

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }
}
