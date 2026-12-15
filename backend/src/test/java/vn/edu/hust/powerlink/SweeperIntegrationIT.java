package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkOutletProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.scheduler.DeskAutoResetSweeper;
import vn.edu.hust.powerlink.scheduler.DeskSweeperRepository;
import vn.edu.hust.powerlink.scheduler.HoldExpirySweeper;
import vn.edu.hust.powerlink.scheduler.OverdueLoanSweeper;
import vn.edu.hust.powerlink.scheduler.PowerlinkSchedulerProperties;
import vn.edu.hust.powerlink.scheduler.TokenCleanupSweeper;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false",
    "powerlink.time.fixed-instant=2026-12-03T03:00:00Z"
})
class SweeperIntegrationIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private Clock clock;

    @Autowired
    private HoldExpirySweeper holdExpirySweeper;

    @Autowired
    private OverdueLoanSweeper overdueLoanSweeper;

    @Autowired
    private DeskAutoResetSweeper deskAutoResetSweeper;

    @Autowired
    private DeskSweeperRepository deskSweeperRepository;

    @Autowired
    private DeskMutationRepository deskMutationRepository;

    @Autowired
    private PowerlinkSchedulerProperties schedulerProperties;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private TokenCleanupSweeper tokenCleanupSweeper;

    @AfterEach
    void cleanupSweeperState() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '2027%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '2027%'");
        jdbcTemplate.update("DELETE FROM desk_reports WHERE student_code LIKE '2027%'");
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code LIKE '2027%'");

        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 6, available_extension_cords = 5 "
                        + "WHERE code = 'D9-T1'"
        );
        jdbcTemplate.update("""
                UPDATE battery_units bu
                SET status = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= 6 THEN 'AVAILABLE'
                        ELSE 'CHARGING'
                    END,
                    charge_percent = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= 6 THEN 100
                        ELSE 65
                    END
                FROM lending_counters lc
                WHERE bu.counter_id = lc.id
                  AND lc.code = 'D9-T1'
                """);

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
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "2027%");
        jdbcTemplate.update("DELETE FROM staff_users WHERE username = 'it_sweeper_staff'");
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = 'AVAILABLE'
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code = 'D9-306'
                """);

        clearCache(CacheNames.COUNTERS);
        clearCache(CacheNames.BUILDINGS);
        clearCache(CacheNames.ROOMS);
    }

    @Test
    void holdExpirySweeperRestoresStockAndRefreshesCountersEtag() {
        EntityExchangeResult<byte[]> initialRes = restTestClient.get().uri("/api/v1/counters")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .returnResult();
        String initialEtag = initialRes.getResponseHeaders().getETag();

        restTestClient.get().uri("/api/v1/counters")
                .header(HttpHeaders.IF_NONE_MATCH, initialEtag)
                .exchange()
                .expectStatus().isNotModified();

        Long d9CounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20270001"
        );
        byte[] holdBody = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .header("X-Student-Code", "20270001")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "counterId", d9CounterId,
                        "studentCode", "20270001",
                        "needExtensionCord", true
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long holdId = jsonMapper.readTree(holdBody).get("holdId").asLong();

        // Warm counters cache while hold is active and grab ETag.
        String duringHoldEtag = restTestClient.get().uri("/api/v1/counters")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .returnResult()
                .getResponseHeaders()
                .getETag();

        jdbcTemplate.update(
                "UPDATE power_holds SET held_at = ?, expires_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(600L)),
                Timestamp.from(clock.instant().minusSeconds(120L)),
                holdId
        );

        int expired = holdExpirySweeper.sweepOnce();
        assertThat(expired).isEqualTo(1);

        String holdStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM power_holds WHERE id = ?", String.class, holdId
        );
        assertThat(holdStatus).isEqualTo("EXPIRED");

        Integer availBat = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9CounterId
        );
        Integer availCord = jdbcTemplate.queryForObject(
                "SELECT available_extension_cords FROM lending_counters WHERE id = ?", Integer.class, d9CounterId
        );
        assertThat(availBat).isEqualTo(6);
        assertThat(availCord).isEqualTo(5);

        restTestClient.get().uri("/api/v1/counters")
                .header(HttpHeaders.IF_NONE_MATCH, duringHoldEtag)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void overdueLoanSweeperMarksActiveLoanOverdueAndStillAllowsStaffReturn() {
        Long d9CounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        String staffToken = issueStaffToken();
        TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, "20270002");

        byte[] loanBody = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCodeOrQr", "20270002",
                        "counterId", d9CounterId,
                        "needExtensionCord", true
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long loanId = jsonMapper.readTree(loanBody).get("loanId").asLong();

        jdbcTemplate.update(
                "UPDATE power_loans SET checked_out_at = ?, due_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(600L)),
                loanId
        );

        int marked = overdueLoanSweeper.sweepOnce();
        assertThat(marked).isEqualTo(1);

        String dbStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM power_loans WHERE id = ?", String.class, loanId
        );
        assertThat(dbStatus).isEqualTo("OVERDUE");

        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9CounterId, "conditionNote", "Returned overdue"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED");
    }

    @Test
    void deskAutoResetSweeperRestoresPortsPreservesMaintenanceAndRefreshesTopologyEtags() {
        Long a1DeskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A1'",
                Long.class
        );
        Long maintDeskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-501' AND d.desk_code = 'D7'",
                Long.class
        );
        Long shiftId = jdbcTemplate.queryForObject(
                "SELECT id FROM class_shifts WHERE code = 'CA_1'", Long.class
        );

        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20270003"
        );
        byte[] checkInBody = restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .header("X-Student-Code", "20270003")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20270003", "portCount", 1))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long activeSessionId = jsonMapper.readTree(checkInBody).get("sessionId").asLong();

        // Also seed an expired ACTIVE session pointing at the MAINTENANCE desk D9-501 D7.
        jdbcTemplate.update(
                """
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES (?, '20270004', ?, 1, 'ACTIVE', ?, ?)
                """,
                maintDeskId,
                shiftId,
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(300L))
        );

        Long a2DeskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );
        jdbcTemplate.update(
                "UPDATE desks SET status = 'MAINTENANCE', free_ports = 0, "
                        + "crowd_override_status = 'MAINTENANCE', crowd_override_expires_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(60L)),
                a2DeskId
        );
        jdbcTemplate.update("UPDATE outlet_ports SET status = 'MAINTENANCE' WHERE desk_id = ?", a2DeskId);

        // Warm topology caches and capture ETags before sweep.
        String buildingsEtag = restTestClient.get().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .returnResult()
                .getResponseHeaders()
                .getETag();
        String roomsEtag = restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .returnResult()
                .getResponseHeaders()
                .getETag();

        jdbcTemplate.update(
                "UPDATE desk_sessions SET checked_in_at = ?, auto_reset_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(10800L)),
                Timestamp.from(clock.instant().minusSeconds(120L)),
                activeSessionId
        );

        int resetCount = deskAutoResetSweeper.sweepOnce();
        assertThat(resetCount).isEqualTo(3);

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, a2DeskId
        )).isEqualTo("AVAILABLE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?", String.class, a2DeskId
        )).isNull();

        String a1Status = jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, a1DeskId
        );
        Integer a1FreePorts = jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, a1DeskId
        );
        String maintStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, maintDeskId
        );
        Integer maintFreePorts = jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, maintDeskId
        );
        assertThat(a1Status).isEqualTo("AVAILABLE");
        assertThat(a1FreePorts).isEqualTo(2);
        assertThat(maintStatus).isEqualTo("MAINTENANCE");
        assertThat(maintFreePorts).isZero();

        Integer portMismatches = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM desks d
                LEFT JOIN (
                    SELECT desk_id,
                           COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS free_cnt
                    FROM outlet_ports
                    GROUP BY desk_id
                ) p ON p.desk_id = d.id
                WHERE d.free_ports <> COALESCE(p.free_cnt, 0)
                """, Integer.class);
        assertThat(portMismatches).isZero();

        restTestClient.get().uri("/api/v1/topology/buildings")
                .header(HttpHeaders.IF_NONE_MATCH, buildingsEtag)
                .exchange()
                .expectStatus().isOk();
        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                .header(HttpHeaders.IF_NONE_MATCH, roomsEtag)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void skipLockedSweepersDoNotBlockOnRowsLockedByConcurrentTransactions()
            throws InterruptedException {
        Long d9CounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 4 WHERE id = ?", d9CounterId
        );

        Long hold1Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO power_holds (
                    counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
                    status, held_at, expires_at
                )
                VALUES (?, '20270011', 'PL-T-9011', 'powerlink://hold/PL-T-9011/20270011', FALSE,
                        'HELD', ?, ?)
                RETURNING id
                """,
                Long.class,
                d9CounterId,
                Timestamp.from(clock.instant().minusSeconds(600L)),
                Timestamp.from(clock.instant().minusSeconds(300L))
        );
        Long hold2Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO power_holds (
                    counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
                    status, held_at, expires_at
                )
                VALUES (?, '20270012', 'PL-T-9012', 'powerlink://hold/PL-T-9012/20270012', FALSE,
                        'HELD', ?, ?)
                RETURNING id
                """,
                Long.class,
                d9CounterId,
                Timestamp.from(clock.instant().minusSeconds(600L)),
                Timestamp.from(clock.instant().minusSeconds(240L))
        );

        CountDownLatch tx1LockedHold = new CountDownLatch(1);
        CountDownLatch tx2DoneHold = new CountDownLatch(1);
        Executor holdLockExecutor = RaceExecutors.virtualThreadPerTask("sweeper-hold-lock");
        CompletableFuture<Void> tx1HoldFuture = CompletableFuture.supplyAsync(() -> {
            transactionTemplate.executeWithoutResult(status -> {
                jdbcTemplate.queryForObject(
                        "SELECT id FROM power_holds WHERE id = ? FOR UPDATE",
                        Long.class,
                        hold1Id
                );
                tx1LockedHold.countDown();
                awaitLatch(tx2DoneHold);
            });
            return null;
        }, holdLockExecutor);

        assertThat(tx1LockedHold.await(5, TimeUnit.SECONDS)).isTrue();
        int sweptHolds = holdExpirySweeper.sweepOnce();
        tx2DoneHold.countDown();
        tx1HoldFuture.join();

        assertThat(sweptHolds).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM power_holds WHERE id = ?", String.class, hold1Id
        )).isEqualTo("HELD");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM power_holds WHERE id = ?", String.class, hold2Id
        )).isEqualTo("EXPIRED");

        // Now verify DeskAutoResetSweeper skips a session whose desk is locked FOR UPDATE.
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

        Long session1Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES (?, '20270021', ?, 1, 'ACTIVE', ?, ?)
                RETURNING id
                """,
                Long.class,
                deskA1,
                shiftId,
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(300L))
        );
        Long session2Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES (?, '20270022', ?, 1, 'ACTIVE', ?, ?)
                RETURNING id
                """,
                Long.class,
                deskA2,
                shiftId,
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(240L))
        );

        CountDownLatch tx1LockedDesk = new CountDownLatch(1);
        CountDownLatch tx2DoneDesk = new CountDownLatch(1);
        Executor deskLockExecutor = RaceExecutors.virtualThreadPerTask("sweeper-desk-lock");
        CompletableFuture<Void> tx1DeskFuture = CompletableFuture.supplyAsync(() -> {
            transactionTemplate.executeWithoutResult(status -> {
                jdbcTemplate.queryForObject(
                        "SELECT id FROM desks WHERE id = ? FOR UPDATE",
                        Long.class,
                        deskA1
                );
                tx1LockedDesk.countDown();
                awaitLatch(tx2DoneDesk);
            });
            return null;
        }, deskLockExecutor);

        assertThat(tx1LockedDesk.await(5, TimeUnit.SECONDS)).isTrue();
        int sweptSessions = deskAutoResetSweeper.sweepOnce();
        tx2DoneDesk.countDown();
        tx1DeskFuture.join();

        assertThat(sweptSessions).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_sessions WHERE id = ?", String.class, session1Id
        )).isEqualTo("ACTIVE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_sessions WHERE id = ?", String.class, session2Id
        )).isEqualTo("AUTO_RESET");
    }

    @Test
    void expiredMaintenanceOpenReportDeactivatesConsensusWithoutDismissingAndAllowsReReport() {
        Long a2DeskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20270005"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20270006"
        );

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20270005", "reportedStatus", "MAINTENANCE", "note", "Socket sparking"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE");

        Long firstMaintId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20270005'",
                Long.class,
                a2DeskId
        );
        jdbcTemplate.update(
                "UPDATE desk_reports SET created_at = ?, expires_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(60L)),
                firstMaintId
        );

        Long legacyOpenId = jdbcTemplate.queryForObject(
                """
                INSERT INTO desk_reports (
                    desk_id, student_code, reported_status, note, created_at, expires_at, status, consensus_active
                )
                VALUES (?, '20270007', 'IN_USE', 'Legacy V10 open report', ?, NULL, 'OPEN', FALSE)
                RETURNING id
                """,
                Long.class,
                a2DeskId,
                Timestamp.from(clock.instant().minusSeconds(7200L))
        );

        deskAutoResetSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, firstMaintId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, firstMaintId
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, firstMaintId
        )).isNull();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, legacyOpenId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, legacyOpenId
        )).isNull();

        // A second student's report alone must NOT hit consensus using the deactivated MAINTENANCE report.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20270006", "reportedStatus", "MAINTENANCE", "note", "Confirmed broken"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE");

        // Same student 20270005 can re-report without 409/unique index collision and now triggers consensus.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20270005", "reportedStatus", "MAINTENANCE", "note", "Still sparking"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);
    }

    @Test
    void nullExpiresAtOpenReportsRespectConfiguredTtlAndPreserveMaintenance() {
        long a2DeskId = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        ));
        long a3DeskId = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A3'",
                Long.class
        ));

        OffsetDateTime ninetyMinsAgo = OffsetDateTime.ofInstant(clock.instant().minusSeconds(5400L), ZoneOffset.UTC);
        OffsetDateTime thirtyMinsAgo = OffsetDateTime.ofInstant(clock.instant().minusSeconds(1800L), ZoneOffset.UTC);
        OffsetDateTime thirtyMinsAhead = OffsetDateTime.ofInstant(clock.instant().plusSeconds(1800L), ZoneOffset.UTC);

        jdbcTemplate.update(
                "UPDATE desks SET status = 'IN_USE', free_ports = 0, "
                        + "crowd_override_status = 'IN_USE', crowd_override_expires_at = ? WHERE id = ?",
                thirtyMinsAhead,
                a2DeskId
        );
        jdbcTemplate.update("UPDATE outlet_ports SET status = 'IN_USE' WHERE desk_id = ?", a2DeskId);

        Long expiredNullInUseId1 = insertNullExpiryReport(a2DeskId, "20270101", "IN_USE", ninetyMinsAgo, true);
        Long expiredNullInUseId2 = insertNullExpiryReport(a2DeskId, "20270105", "IN_USE", ninetyMinsAgo, true);
        Long expiredNullMaintId = insertNullExpiryReport(a2DeskId, "20270102", "MAINTENANCE", ninetyMinsAgo, true);
        Long activeNullInUseId = insertNullExpiryReport(a2DeskId, "20270103", "IN_USE", thirtyMinsAgo, true);
        Long inactiveNullInUseId = insertNullExpiryReport(a2DeskId, "20270104", "IN_USE", ninetyMinsAgo, false);

        deskAutoResetSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, expiredNullInUseId1
        )).isEqualTo("DISMISSED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, expiredNullInUseId1
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, expiredNullInUseId1
        )).isEqualTo("system_ttl");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, expiredNullInUseId2
        )).isEqualTo("DISMISSED");

        // MAINTENANCE with expires_at IS NULL must stay OPEN while deactivating consensus.
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, expiredNullMaintId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, expiredNullMaintId
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, expiredNullMaintId
        )).isNull();

        // Within TTL (30m < 60m) and pre-deactivated (consensus_active = FALSE) remain untouched.
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, activeNullInUseId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, activeNullInUseId
        )).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, inactiveNullInUseId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, inactiveNullInUseId
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, inactiveNullInUseId
        )).isNull();

        // Crowd override on A2 had only 1 remaining IN_USE report (< threshold 2), so it clears to AVAILABLE.
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, a2DeskId
        )).isEqualTo("AVAILABLE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?", String.class, a2DeskId
        )).isNull();

        // Verify custom TTL (30m) and exact boundary equality (created_at + 30m == now).
        Long customBoundaryExpiredId = insertNullExpiryReport(
                a3DeskId,
                "20270106",
                "IN_USE",
                OffsetDateTime.ofInstant(clock.instant().minusSeconds(1800L), ZoneOffset.UTC),
                true
        );
        Long customWithinTtlId = insertNullExpiryReport(
                a3DeskId,
                "20270107",
                "IN_USE",
                OffsetDateTime.ofInstant(clock.instant().minusSeconds(1799L), ZoneOffset.UTC),
                true
        );
        DeskAutoResetSweeper customTtlSweeper = new DeskAutoResetSweeper(
                deskSweeperRepository,
                deskMutationRepository,
                transactionTemplate,
                cacheManager,
                schedulerProperties,
                clock,
                new PowerlinkOutletProperties(2, 30, 45)
        );
        customTtlSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, customBoundaryExpiredId
        )).isEqualTo("DISMISSED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, customBoundaryExpiredId
        )).isEqualTo("system_ttl");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, customWithinTtlId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, customWithinTtlId
        )).isTrue();
    }

    @Test
    void tokenCleanupSweeperPreservesResentActiveUnverifiedUserAndDeletesStaleUnverifiedUser() {
        OffsetDateTime staleCreatedAt = OffsetDateTime.ofInstant(
                clock.instant().minusSeconds(26L * 3600L), ZoneOffset.UTC
        );
        OffsetDateTime expiredAt = OffsetDateTime.ofInstant(
                clock.instant().minusSeconds(3600L), ZoneOffset.UTC
        );
        OffsetDateTime activeExpiresAt = OffsetDateTime.ofInstant(
                clock.instant().plusSeconds(23L * 3600L), ZoneOffset.UTC
        );

        Long resentUserId = jdbcTemplate.queryForObject(
                """
                INSERT INTO app_users (
                    username, password_hash, role, display_name, student_code,
                    email, email_verified, auth_provider, must_set_password,
                    token_version, enabled, created_at, updated_at
                )
                VALUES (
                    '20270901', '$2a$10$hash', 'ROLE_STUDENT', 'Resent Student', '20270901',
                    'resent20270901@sis.hust.edu.vn', FALSE, 'LOCAL', FALSE,
                    1, TRUE, ?, ?
                )
                RETURNING id
                """,
                Long.class,
                staleCreatedAt,
                staleCreatedAt
        );
        // Active resent verification token keeps 20270901 protected even though created_at > 24h ago.
        jdbcTemplate.update(
                """
                INSERT INTO email_verification_tokens (user_id, token_hash, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                resentUserId,
                TokenService.sha256Hex("active-resent-token-20270901"),
                OffsetDateTime.ofInstant(clock.instant().minusSeconds(3600L), ZoneOffset.UTC),
                activeExpiresAt
        );

        Long staleUserId = jdbcTemplate.queryForObject(
                """
                INSERT INTO app_users (
                    username, password_hash, role, display_name, student_code,
                    email, email_verified, auth_provider, must_set_password,
                    token_version, enabled, created_at, updated_at
                )
                VALUES (
                    '20270902', '$2a$10$hash', 'ROLE_STUDENT', 'Stale Student', '20270902',
                    'stale20270902@sis.hust.edu.vn', FALSE, 'LOCAL', FALSE,
                    1, TRUE, ?, ?
                )
                RETURNING id
                """,
                Long.class,
                staleCreatedAt,
                staleCreatedAt
        );
        jdbcTemplate.update(
                """
                INSERT INTO email_verification_tokens (user_id, token_hash, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                staleUserId,
                TokenService.sha256Hex("expired-token-20270902"),
                staleCreatedAt,
                expiredAt
        );

        tokenCleanupSweeper.sweepOnce();

        Integer resentCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE username = '20270901'",
                Integer.class
        );
        Integer staleCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE username = '20270902'",
                Integer.class
        );
        assertThat(resentCount).isEqualTo(1);
        assertThat(staleCount).isZero();
    }

    private Long insertNullExpiryReport(
            long deskId,
            String studentCode,
            String reportedStatus,
            OffsetDateTime createdAt,
            boolean consensusActive
    ) {
        return jdbcTemplate.queryForObject(
                """
                INSERT INTO desk_reports (
                    desk_id, student_code, reported_status, note, created_at, expires_at, status, consensus_active
                )
                VALUES (?, ?, ?, 'Pre-V10 null expiry report', ?, NULL, 'OPEN', ?)
                RETURNING id
                """,
                Long.class,
                deskId,
                studentCode,
                reportedStatus,
                createdAt,
                consensusActive
        );
    }

    private void awaitLatch(CountDownLatch latch) {
        try {
            assertThat(latch.await(5, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException ex) {
            throw new IllegalStateException("Interrupted while holding row lock in test.", ex);
        }
    }

    private String issueStaffToken() {
        String username = "it_sweeper_staff";
        String rawPw = "pw-" + UUID.randomUUID();
        StaffUserEntity staff = staffUserRepository.findByUsername(username)
                .orElseGet(() -> new StaffUserEntity(username, passwordEncoder.encode(rawPw), "ROLE_STAFF", 1L, true));
        staff.setPasswordHash(passwordEncoder.encode(rawPw));
        staffUserRepository.save(staff);

        byte[] res = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", rawPw))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode json = jsonMapper.readTree(res);
        return json.get("token").asString();
    }

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }
}
