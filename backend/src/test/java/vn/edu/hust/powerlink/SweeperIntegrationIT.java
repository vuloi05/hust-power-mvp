package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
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
import vn.edu.hust.powerlink.scheduler.DeskAutoResetSweeper;
import vn.edu.hust.powerlink.scheduler.HoldExpirySweeper;
import vn.edu.hust.powerlink.scheduler.OverdueLoanSweeper;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false"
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
    private HoldExpirySweeper holdExpirySweeper;

    @Autowired
    private OverdueLoanSweeper overdueLoanSweeper;

    @Autowired
    private DeskAutoResetSweeper deskAutoResetSweeper;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @AfterEach
    void cleanupSweeperState() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '2027%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '2027%'");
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
                    free_ports = d.total_ports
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
        String studentToken = tokenService.issueStudentToken("20270001").token();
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
                "UPDATE power_holds SET held_at = NOW() - INTERVAL '10 minutes', "
                        + "expires_at = NOW() - INTERVAL '2 minutes' WHERE id = ?",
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
                "UPDATE power_loans SET checked_out_at = NOW() - INTERVAL '2 hours', "
                        + "due_at = NOW() - INTERVAL '10 minutes' WHERE id = ?",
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

        String studentToken = tokenService.issueStudentToken("20270003").token();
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
                VALUES (?, '20270004', ?, 1, 'ACTIVE', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '5 minutes')
                """,
                maintDeskId,
                shiftId
        );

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
                "UPDATE desk_sessions SET checked_in_at = NOW() - INTERVAL '3 hours', "
                        + "auto_reset_at = NOW() - INTERVAL '2 minutes' WHERE id = ?",
                activeSessionId
        );

        int resetCount = deskAutoResetSweeper.sweepOnce();
        assertThat(resetCount).isEqualTo(2);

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
                        'HELD', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '5 minutes')
                RETURNING id
                """,
                Long.class,
                d9CounterId
        );
        Long hold2Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO power_holds (
                    counter_id, student_code, pickup_code, qr_payload, need_extension_cord,
                    status, held_at, expires_at
                )
                VALUES (?, '20270012', 'PL-T-9012', 'powerlink://hold/PL-T-9012/20270012', FALSE,
                        'HELD', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '4 minutes')
                RETURNING id
                """,
                Long.class,
                d9CounterId
        );

        CountDownLatch tx1LockedHold = new CountDownLatch(1);
        CountDownLatch tx2DoneHold = new CountDownLatch(1);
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
        });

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
                VALUES (?, '20270021', ?, 1, 'ACTIVE', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '5 minutes')
                RETURNING id
                """,
                Long.class,
                deskA1,
                shiftId
        );
        Long session2Id = jdbcTemplate.queryForObject(
                """
                INSERT INTO desk_sessions (
                    desk_id, student_code, shift_id, port_count, status, checked_in_at, auto_reset_at
                )
                VALUES (?, '20270022', ?, 1, 'ACTIVE', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '4 minutes')
                RETURNING id
                """,
                Long.class,
                deskA2,
                shiftId
        );

        CountDownLatch tx1LockedDesk = new CountDownLatch(1);
        CountDownLatch tx2DoneDesk = new CountDownLatch(1);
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
        });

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
