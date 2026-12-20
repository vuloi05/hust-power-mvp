package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Locale;
import java.util.Map;
import java.util.UUID;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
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
    "powerlink.scheduler.enabled=false"
})
class LendingLifecycleIT {

    private static final String STUDENT_A = "20280001";
    private static final String STUDENT_B = "20280002";
    private static final String UNSEEDED_MSSV = "20235776";

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @AfterEach
    void restoreBaselineState() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '2028%' OR student_code = ?",
                UNSEEDED_MSSV);
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '2028%' OR student_code = ?",
                UNSEEDED_MSSV);
        jdbcTemplate.update("DELETE FROM battery_units WHERE serial_code LIKE '%-R%'");
        jdbcTemplate.update(
                "UPDATE lending_settings SET allow_walk_in_unregistered_checkout = FALSE,"
                        + " extension_window_minutes = 120 WHERE id = 1");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "2028%");
        jdbcTemplate.update("DELETE FROM staff_users WHERE username = 'it_lifecycle_lending_staff'");

        restoreCounter("D9-T1", 6, 10, 5, 8);
        restoreCounter("TC-T1", 5, 8, 4, 6);
        restoreCounter("D4-T1", 4, 8, 4, 6);
        restoreCounter("TQB-T3", 7, 10, 5, 8);
        restoreCounter("TQB-T4", 0, 10, 3, 8);

        Cache cache = cacheManager.getCache(CacheNames.COUNTERS);
        if (cache != null) {
            cache.clear();
        }
    }

    @Test
    void countersSupportFilterEtagAndLocalizedOutOfStockResponses() {
        EntityExchangeResult<byte[]> allRes = restTestClient.get().uri("/api/v1/counters")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v)
                        .contains("no-cache")
                        .contains("private")
                        .doesNotContain("max-age=15")
                        .doesNotContain("public")
                        .doesNotContain("no-store"))
                .expectBody()
                .jsonPath("$.length()").isEqualTo(5)
                .returnResult();

        JsonNode allJson = jsonMapper.readTree(allRes.getResponseBody());
        JsonNode tqbT4 = findCounter(allJson, "TQB-T4");
        JsonNode d9T1 = findCounter(allJson, "D9-T1");
        assertThat(tqbT4.get("availableBatteries").asInt()).isZero();
        assertThat(tqbT4.get("nearestAvailableCounter").get("counterCode").asString()).isEqualTo("TQB-T3");
        assertThat(d9T1.get("nearestAvailableCounter").isNull()).isTrue();

        String etag = allRes.getResponseHeaders().getETag();
        assertThat(etag).isNotBlank().startsWith("W/\"");
        restTestClient.get().uri("/api/v1/counters")
                .header(HttpHeaders.IF_NONE_MATCH, etag)
                .exchange()
                .expectStatus().isNotModified();

        restTestClient.get().uri("/api/v1/counters?buildingCode=TQB")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(2);

        long tqbT4Id = tqbT4.get("id").asLong();
        String viDetail = postOutOfStockHoldAndReadDetail(tqbT4Id, "vi");
        String enDetail = postOutOfStockHoldAndReadDetail(tqbT4Id, "en");
        String jaDetail = postOutOfStockHoldAndReadDetail(tqbT4Id, "ja");
        assertThat(viDetail).isNotEqualTo(enDetail).contains("Quầy");
        assertThat(jaDetail).isNotEqualTo(enDetail).contains("カウンター");
    }

    @Test
    void fullHoldCheckoutExtendSwapReturnAndStaffLoansLifecycleWorksEndToEnd() {
        EntityExchangeResult<byte[]> initialCountersRes = restTestClient.get().uri("/api/v1/counters")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String countersEtagBefore = initialCountersRes.getResponseHeaders().getETag();
        JsonNode allCounters = jsonMapper.readTree(initialCountersRes.getResponseBody());
        long d9Id = findCounter(allCounters, "D9-T1").get("id").asLong();
        int d9AvailBefore = findCounter(allCounters, "D9-T1").get("availableBatteries").asInt();
        long tcId = findCounter(allCounters, "TC-T1").get("id").asLong();
        String staffToken = issueStaffToken();
        String tcStaffToken = loginUser("staff_tc", securityProperties.staffBootstrapPassword());
        String studentTokenA = issueStudentToken(STUDENT_A);
        String studentTokenB = issueStudentToken(STUDENT_B);

        // 1. Create hold -> counters cache evicted & stale ETag returns fresh 200 with updated stock -> cancel -> ...
        byte[] hold1Bytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", true))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.status").isEqualTo("HELD")
                .returnResult()
                .getResponseBody();
        long hold1Id = jsonMapper.readTree(hold1Bytes).get("holdId").asLong();

        EntityExchangeResult<byte[]> countersAfterHoldRes = restTestClient.get().uri("/api/v1/counters")
                .header(HttpHeaders.IF_NONE_MATCH, countersEtagBefore)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        assertThat(countersAfterHoldRes.getResponseHeaders().getETag()).isNotBlank().isNotEqualTo(countersEtagBefore);
        JsonNode d9AfterHold = findCounter(jsonMapper.readTree(countersAfterHoldRes.getResponseBody()), "D9-T1");
        assertThat(d9AfterHold.get("availableBatteries").asInt()).isEqualTo(d9AvailBefore - 1);

        restTestClient.delete().uri("/api/v1/holds/" + hold1Id + "?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        restTestClient.delete().uri("/api/v1/holds/" + hold1Id + "?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("CANCELLED");

        restTestClient.delete().uri("/api/v1/holds/" + hold1Id + "?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // 2. Create hold2 -> verify cross-counter checkout 409 -> checkout via qrPayload 201.
        byte[] hold2Bytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", true))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode hold2 = jsonMapper.readTree(hold2Bytes);
        long hold2Id = hold2.get("holdId").asLong();
        String qrPayload = hold2.get("qrPayload").asString();

        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", qrPayload, "counterId", tcId, "holdId", hold2Id))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", qrPayload, "counterId", tcId, "holdId", hold2Id))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("CONFLICT_WRONG_COUNTER");

        byte[] loanBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", qrPayload, "counterId", d9Id, "holdId", hold2Id))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .jsonPath("$.batteryChargePercent").isEqualTo(100)
                .jsonPath("$.hasExtensionCord").isEqualTo(true)
                .jsonPath("$.maxExtensions").isEqualTo(2)
                .returnResult()
                .getResponseBody();
        JsonNode loanJson = jsonMapper.readTree(loanBytes);
        long loanId = loanJson.get("loanId").asLong();
        String firstSerial = loanJson.get("batterySerial").asString();

        // 3. GET /api/v1/staff/loans bare array with filters + Cache-Control: no-store.
        restTestClient.get()
                .uri("/api/v1/staff/loans?counterId=" + d9Id + "&status=ACTIVE&studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].loanId").isEqualTo(loanId);

        // 4. Extend blocked outside configured window (409 EXTENSION_WINDOW_NOT_OPEN), then allowed inside <= 5m:
        //    validation (45 -> 400 field=extendMinutes), +30, +60, 3rd -> 409 INVALID_STATE_TRANSITION.
        jdbcTemplate.update("UPDATE lending_settings SET extension_window_minutes = 5 WHERE id = 1");
        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 30))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("EXTENSION_WINDOW_NOT_OPEN");
        jdbcTemplate.update("UPDATE lending_settings SET extension_window_minutes = 120 WHERE id = 1");

        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = NOW() + INTERVAL '4 minutes' WHERE id = ?",
                loanId
        );

        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 45))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("extendMinutes");

        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 30))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.extensionCount").isEqualTo(1);

        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = NOW() + INTERVAL '4 minutes' WHERE id = ?",
                loanId
        );

        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 60))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.extensionCount").isEqualTo(2);

        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 30))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // 5. Swap battery -> new serial & 100% charge.
        byte[] swapBytes = restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/swap")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "returnedUnitStatus", "AVAILABLE"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .jsonPath("$.batteryChargePercent").isEqualTo(100)
                .returnResult()
                .getResponseBody();
        String swappedSerial = jsonMapper.readTree(swapBytes).get("batterySerial").asString();
        assertThat(swappedSerial).isNotEqualTo(firstSerial);

        // 6. Cross-counter return at TC-T1 (authorized by tcStaffToken) preserves battery & cord DB invariants!
        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "counterId", tcId,
                        "conditionNote", "Returned at TC-T1",
                        "returnedUnitStatus", "AVAILABLE"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED")
                .jsonPath("$.conditionNote").isEqualTo("Returned at TC-T1");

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

        // 7. Student lending-status shows RETURNED history and rejects IDOR.
        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/lending-status")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.activeHold").isEmpty()
                .jsonPath("$.activeLoan").isEmpty()
                .jsonPath("$.history[0].loanId").isEqualTo(loanId)
                .jsonPath("$.history[0].status").isEqualTo("RETURNED");

        restTestClient.get().uri("/api/v1/student/lending-status")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.history[0].loanId").isEqualTo(loanId);

        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/lending-status")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        // 8. Restock validation (0,0 -> 200; -1,-2 -> 400 >= 2 violations) & RBAC checks.
        restTestClient.post().uri("/api/v1/staff/counters/" + d9Id + "/restock")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("addedBatteries", 0, "addedExtensionCords", 0))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/staff/counters/" + d9Id + "/restock")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("addedBatteries", -1, "addedExtensionCords", -2))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations.length()").value(len -> assertThat((Integer) len).isGreaterThanOrEqualTo(2));

        restTestClient.get().uri("/api/v1/staff/loans")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        String studentToken = issueStudentToken(STUDENT_A);
        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        // 9. GAP-03: Comma-separated status=ACTIVE,OVERDUE returns both ACTIVE and OVERDUE loans.
        byte[] overdueCheckout = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", STUDENT_B, "counterId", d9Id, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long overdueLoanId = jsonMapper.readTree(overdueCheckout).get("loanId").asLong();
        jdbcTemplate.update("UPDATE power_loans SET status = 'OVERDUE' WHERE id = ?", overdueLoanId);

        restTestClient.get()
                .uri("/api/v1/staff/loans?counterId=" + d9Id + "&status=ACTIVE&studentCode=" + STUDENT_B)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        restTestClient.get()
                .uri("/api/v1/staff/loans?counterId=" + d9Id + "&status=ACTIVE,OVERDUE&studentCode=" + STUDENT_B)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].loanId").isEqualTo(overdueLoanId)
                .jsonPath("$[0].status").isEqualTo("OVERDUE");

        restTestClient.post().uri("/api/v1/staff/loans/" + overdueLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "conditionNote", "Overdue returned"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED");

        // 10. GAP-12: Expired hold is atomically expired & stock restored inline when creating a new hold.
        Integer d9BeforeExpire = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9Id
        );
        byte[] expiredHoldBody = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", true))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long expiredHoldId = jsonMapper.readTree(expiredHoldBody).get("holdId").asLong();
        jdbcTemplate.update(
                "UPDATE power_holds SET held_at = NOW() - INTERVAL '10 minutes', "
                        + "expires_at = NOW() - INTERVAL '1 minute' WHERE id = ?",
                expiredHoldId
        );

        byte[] replacementHoldBody = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", tcId, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.status").isEqualTo("HELD")
                .jsonPath("$.counterCode").isEqualTo("TC-T1")
                .returnResult()
                .getResponseBody();
        long replacementHoldId = jsonMapper.readTree(replacementHoldBody).get("holdId").asLong();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM power_holds WHERE id = ?", String.class, expiredHoldId
        )).isEqualTo("EXPIRED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9Id
        )).isEqualTo(d9BeforeExpire);

        restTestClient.delete().uri("/api/v1/holds/" + replacementHoldId + "?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isOk();

        // 11. Expired hold at D9-T1 is auto-expired during walk-in staffCheckout at TC-T1.
        byte[] walkInExpiredHold = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long staleHoldId = jsonMapper.readTree(walkInExpiredHold).get("holdId").asLong();
        jdbcTemplate.update(
                "UPDATE power_holds SET held_at = NOW() - INTERVAL '10 minutes', "
                        + "expires_at = NOW() - INTERVAL '1 minute' WHERE id = ?",
                staleHoldId
        );

        byte[] walkInLoanBody = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", STUDENT_A, "counterId", tcId, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .jsonPath("$.counterCode").isEqualTo("TC-T1")
                .returnResult()
                .getResponseBody();
        long walkInLoanId = jsonMapper.readTree(walkInLoanBody).get("loanId").asLong();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM power_holds WHERE id = ?", String.class, staleHoldId
        )).isEqualTo("EXPIRED");

        // Cross-counter swap (TC-T1 loan -> D9-T1 by staff_d9) + extend + swap OUT_OF_STOCK.
        long tqbT4Id = findCounter(allCounters, "TQB-T4").get("id").asLong();
        String tqb4StaffToken = loginUser("staff_tqb4", securityProperties.staffBootstrapPassword());
        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/swap")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tqb4StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", tqbT4Id))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("OUT_OF_STOCK");

        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/swap")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("ACTIVE");

        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = NOW() + INTERVAL '4 minutes' WHERE id = ?",
                walkInLoanId
        );

        restTestClient.post().uri("/api/v1/student/loans/" + walkInLoanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("extendMinutes", 30))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.extensionCount").isEqualTo(1);

        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isOk();

        // Double return, swap on RETURNED loan, and nonexistent loan error branches.
        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/swap")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        restTestClient.post().uri("/api/v1/staff/loans/999999/swap")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isNotFound();

        restTestClient.post().uri("/api/v1/staff/loans/999999/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isNotFound();

        // Positive restock creates new PL-...-R... battery units & increments stock counters.
        // D9-T1 lost 1 cord to TC-T1 in step 6 (8->7) and regained +1 battery in step 11 swap (9->10).
        restTestClient.post().uri("/api/v1/staff/counters/" + d9Id + "/restock")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("addedBatteries", 2, "addedExtensionCords", 1))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.totalBatteries").isEqualTo(12)
                .jsonPath("$.totalExtensionCords").isEqualTo(8);
        Integer restockedUnits = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM battery_units WHERE counter_id = ? AND serial_code LIKE 'PL-%-R%'",
                Integer.class,
                d9Id
        );
        assertThat(restockedUnits).isEqualTo(2);
    }

    @Test
    void qrNormalizationSupportsWalkInCanonicalLegacyCrossCounterLookupAndRejectsUnmatchedPickup() {
        JsonNode allCounters = jsonMapper.readTree(
                restTestClient.get().uri("/api/v1/counters")
                        .exchange()
                        .expectStatus().isOk()
                        .expectBody()
                        .returnResult()
                        .getResponseBody()
        );
        long d9Id = findCounter(allCounters, "D9-T1").get("id").asLong();
        long tcId = findCounter(allCounters, "TC-T1").get("id").asLong();
        String staffToken = issueStaffToken();

        // 1. Unmatched pickup code PL-9999 is rejected cleanly and NEVER creates a walk-in loan.
        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", "pl-9999", "counterId", d9Id, "needExtensionCord", false))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        Integer bogusLoans = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM power_loans WHERE UPPER(student_code) = 'PL-9999'",
                Integer.class
        );
        assertThat(bogusLoans).isZero();

        // 2. Unregistered walk-in MSSV 20235776 fails 403 when flag=false, succeeds once admin enables it.
        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", UNSEEDED_MSSV, "counterId", d9Id, "needExtensionCord", false))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_WALK_IN_DISABLED");

        String adminToken = loginUser("admin_hust", securityProperties.adminBootstrapPassword());
        restTestClient.patch().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("allowWalkInUnregisteredCheckout", true))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.allowWalkInUnregisteredCheckout").isEqualTo(true);

        byte[] walkInBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", UNSEEDED_MSSV, "counterId", d9Id, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.studentCode").isEqualTo(UNSEEDED_MSSV)
                .jsonPath("$.counterCode").isEqualTo("D9-T1")
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .returnResult()
                .getResponseBody();
        long walkInLoanId = jsonMapper.readTree(walkInBytes).get("loanId").asLong();

        restTestClient.get()
                .uri("/api/v1/staff/loans?studentCode=" + UNSEEDED_MSSV + "&status=ACTIVE,OVERDUE")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].loanId").isEqualTo(walkInLoanId)
                .jsonPath("$[0].counterCode").isEqualTo("D9-T1");

        String tcStaffToken = loginUser("staff_tc", securityProperties.staffBootstrapPassword());
        restTestClient.post().uri("/api/v1/staff/loans/" + walkInLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", tcId, "conditionNote", "Cross-counter return"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED")
                .jsonPath("$.batteryChargePercent").isEqualTo(20);

        restTestClient.patch().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("allowWalkInUnregisteredCheckout", false))
                .exchange()
                .expectStatus().isOk();

        // 3. Canonical powerlink://hold/<pickupCode>/<studentCode> checkout (mixed case + trailing slash) -> 201.
        String studentTokenA = issueStudentToken(STUDENT_A);
        byte[] holdCanonBytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode holdCanon = jsonMapper.readTree(holdCanonBytes);
        String canonPickup = holdCanon.get("pickupCode").asString();

        // Embedded studentCode mismatch in Hold URI is rejected with 409 INVALID_STATE_TRANSITION.
        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCodeOrQr", "powerlink://hold/" + canonPickup + "/" + STUDENT_B,
                        "counterId", d9Id
                ))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        byte[] canonLoanBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCodeOrQr",
                        "POWERLINK://HOLD/" + canonPickup.toLowerCase(Locale.ROOT) + "/" + STUDENT_A + "/",
                        "counterId", d9Id
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.studentCode").isEqualTo(STUDENT_A)
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .returnResult()
                .getResponseBody();
        long canonLoanId = jsonMapper.readTree(canonLoanBytes).get("loanId").asLong();

        restTestClient.post().uri("/api/v1/staff/loans/" + canonLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isOk();

        // 4. Legacy POWERLINK:HOLD:<holdId>:<pickupCode> checkout without explicit holdId -> 201.
        String studentTokenB = issueStudentToken(STUDENT_B);
        byte[] holdLegacyBytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", tcId, "studentCode", STUDENT_B, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode holdLegacy = jsonMapper.readTree(holdLegacyBytes);
        long legacyHoldId = holdLegacy.get("holdId").asLong();
        String legacyPickup = holdLegacy.get("pickupCode").asString();

        byte[] legacyLoanBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCodeOrQr",
                        "powerlink:hold:" + legacyHoldId + ":" + legacyPickup.toLowerCase(Locale.ROOT),
                        "counterId", tcId
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.studentCode").isEqualTo(STUDENT_B)
                .jsonPath("$.counterCode").isEqualTo("TC-T1")
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .returnResult()
                .getResponseBody();
        long legacyLoanId = jsonMapper.readTree(legacyLoanBytes).get("loanId").asLong();

        restTestClient.post().uri("/api/v1/staff/loans/" + legacyLoanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", tcId))
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void enforcesStaffCounterScopingHoldsQueueAndChargingDefaultOnReturn() {
        JsonNode allCounters = jsonMapper.readTree(
                restTestClient.get().uri("/api/v1/counters")
                        .exchange()
                        .expectStatus().isOk()
                        .expectBody()
                        .returnResult()
                        .getResponseBody()
        );
        long d9Id = findCounter(allCounters, "D9-T1").get("id").asLong();
        long tcId = findCounter(allCounters, "TC-T1").get("id").asLong();
        String d9StaffToken = issueStaffToken();
        String tcStaffToken = loginUser("staff_tc", securityProperties.staffBootstrapPassword());
        String studentToken = issueStudentToken(STUDENT_A);

        restTestClient.get().uri("/api/v1/staff/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.allowWalkInUnregisteredCheckout").isEqualTo(false)
                .jsonPath("$.maxRestockDelta").isEqualTo(50);

        restTestClient.get().uri("/api/v1/staff/loans?counterId=" + tcId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

        restTestClient.get().uri("/api/v1/staff/holds?counterId=" + tcId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

        restTestClient.get().uri("/api/v1/staff/counters/" + tcId + "/units")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

        // Student creates D9-T1 hold -> D9 staff sees it via /staff/holds, TC staff does not.
        byte[] holdBytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long holdId = jsonMapper.readTree(holdBytes).get("holdId").asLong();

        restTestClient.get().uri("/api/v1/staff/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].holdId").isEqualTo(holdId);

        restTestClient.get().uri("/api/v1/staff/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        byte[] checkedOutBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", STUDENT_A, "counterId", d9Id, "holdId", holdId))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode checkedOut = jsonMapper.readTree(checkedOutBytes);
        long loanId = checkedOut.get("loanId").asLong();
        String loanSerial = checkedOut.get("batterySerial").asString();

        // Reject LOANED or MAINTENANCE on return.
        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "returnedUnitStatus", "LOANED"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Default return marks unit CHARGING (20%) and does NOT increment available_batteries (stays 5).
        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED")
                .jsonPath("$.batteryChargePercent").isEqualTo(20);

        assertThat(jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9Id
        )).isEqualTo(5);

        byte[] unitsBytes = restTestClient.get().uri("/api/v1/staff/counters/" + d9Id + "/units")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode returnedUnit = findUnitBySerial(jsonMapper.readTree(unitsBytes), loanSerial);
        assertThat(returnedUnit.get("status").asString()).isEqualTo("CHARGING");
        long returnedUnitId = returnedUnit.get("id").asLong();
        assertThat(returnedUnitId).isPositive();

        // Staff marks unit AVAILABLE -> chargePercent=100, available_batteries increments back to 6.
        restTestClient.patch().uri("/api/v1/staff/counters/" + d9Id + "/units/" + returnedUnitId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("status", "AVAILABLE"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.chargePercent").isEqualTo(100);

        assertThat(jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9Id
        )).isEqualTo(6);

        restTestClient.post().uri("/api/v1/staff/counters/" + d9Id + "/restock")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("addedBatteries", 51, "addedExtensionCords", 0))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void supportsNarrowCrossCounterLoanLookupWhileKeepingListingCounterScoped() {
        JsonNode allCounters = jsonMapper.readTree(
                restTestClient.get().uri("/api/v1/counters")
                        .exchange()
                        .expectStatus().isOk()
                        .expectBody()
                        .returnResult()
                        .getResponseBody()
        );
        long d9Id = findCounter(allCounters, "D9-T1").get("id").asLong();
        long tcId = findCounter(allCounters, "TC-T1").get("id").asLong();
        String d9StaffToken = issueStaffToken();
        String tcStaffToken = loginUser("staff_tc", securityProperties.staffBootstrapPassword());
        String studentTokenA = issueStudentToken(STUDENT_A);

        byte[] holdBytes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode holdJson = jsonMapper.readTree(holdBytes);
        String qrPayload = holdJson.get("qrPayload").asString();
        String pickupCode = holdJson.get("pickupCode").asString();

        byte[] loanBytes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", qrPayload, "counterId", d9Id))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long loanId = jsonMapper.readTree(loanBytes).get("loanId").asLong();

        // Standard listing remains strictly counter-scoped for ROLE_STAFF.
        restTestClient.get()
                .uri("/api/v1/staff/loans?studentCode=" + STUDENT_A + "&status=ACTIVE,OVERDUE")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        // Narrow lookup finds D9-T1 loan for TC-T1 staff via studentCode OR loanQr without extra fields.
        byte[] lookupByStudent = restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].loanId").isEqualTo(loanId)
                .jsonPath("$[0].studentCode").isEqualTo(STUDENT_A)
                .jsonPath("$[0].counterCode").isEqualTo("D9-T1")
                .returnResult()
                .getResponseBody();
        JsonNode lookupItem = jsonMapper.readTree(lookupByStudent).get(0);
        assertThat(lookupItem.has("conditionNote")).isFalse();
        assertThat(lookupItem.has("extensionCount")).isFalse();
        assertThat(lookupItem.has("batteryChargePercent")).isFalse();

        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/staff/loans/lookup")
                        .queryParam("loanQr", qrPayload).build())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(1)
                .jsonPath("$[0].loanId").isEqualTo(loanId);

        // Bare pickup code, legacy hold URIs, numeric loanId, serials, and wildcards MUST be rejected (400).
        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?loanQr=" + pickupCode)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?loanQr=powerlink:hold:1:" + pickupCode)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?loanQr=powerlink:hold:" + pickupCode)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?loanQr=" + loanId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?loanQr=PL-D9-T1-01")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/staff/loans/lookup")
                        .queryParam("loanQr", "powerlink://hold/" + pickupCode + "/2021%").build())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Student-bound hold QR with wrong studentCode must NOT match the active loan.
        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/staff/loans/lookup")
                        .queryParam("loanQr", "powerlink://hold/" + pickupCode + "/20229999").build())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        // Missing params, both params, or malformed QR -> 400 VALIDATION_ERROR.
        restTestClient.get().uri("/api/v1/staff/loans/lookup")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/staff/loans/lookup")
                        .queryParam("studentCode", STUDENT_A)
                        .queryParam("loanQr", qrPayload)
                        .build())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get().uri("/api/v1/staff/loans/lookup?loanQr=INVALID_QR")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Unregistered walk-in refusal -> 403 FORBIDDEN_WALK_IN_DISABLED.
        restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", UNSEEDED_MSSV, "counterId", tcId))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_WALK_IN_DISABLED");

        // Lookup resists wildcard/partial MSSV enumeration; out-of-scope return gets 403 FORBIDDEN_COUNTER_SCOPE.
        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=2028%25")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=202800")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=202800__")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);

        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + d9StaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "counterId", tcId,
                        "conditionNote", "D9 staff attempting return at TC counter",
                        "returnedUnitStatus", "AVAILABLE"
                ))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

        // Cross-counter return at TC-T1 closes the loan and excludes it from future lookup results.
        restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "counterId", tcId,
                        "conditionNote", "Returned cross-counter at TC-T1",
                        "returnedUnitStatus", "AVAILABLE"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RETURNED");

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=" + STUDENT_A)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.length()").isEqualTo(0);
    }

    private String postOutOfStockHoldAndReadDetail(long counterId, String lang) {
        String studentToken = issueStudentToken(STUDENT_A);
        byte[] body = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .header("X-Student-Code", STUDENT_A)
                .header(HttpHeaders.ACCEPT_LANGUAGE, lang)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", counterId, "studentCode", STUDENT_A, "needExtensionCord", false))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("OUT_OF_STOCK")
                .jsonPath("$.suggestedAlternatives[0].counterCode").isEqualTo("TQB-T3")
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(body).get("detail").asString();
    }

    private JsonNode findCounter(JsonNode array, String code) {
        for (JsonNode item : array) {
            if (code.equals(item.get("code").asString())) {
                return item;
            }
        }
        throw new AssertionError("Missing counter " + code);
    }

    private JsonNode findUnitBySerial(JsonNode array, String serialCode) {
        for (JsonNode item : array) {
            if (serialCode.equals(item.get("serialCode").asString())) {
                return item;
            }
        }
        throw new AssertionError("Missing battery unit " + serialCode);
    }

    private void restoreCounter(String code, int availBat, int totalBat, int availCord, int totalCord) {
        Long counterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = ?", Long.class, code
        );
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET available_batteries = ?,
                    total_batteries = ?,
                    available_extension_cords = ?,
                    total_extension_cords = ?
                WHERE id = ?
                """,
                availBat, totalBat, availCord, totalCord, counterId
        );
        jdbcTemplate.update(
                """
                UPDATE battery_units
                SET counter_id = ?,
                    status = CASE
                        WHEN RIGHT(serial_code, 2)::INTEGER <= ? THEN 'AVAILABLE'
                        WHEN serial_code IN ('PL-TC-T1-07', 'PL-D4-T1-07') THEN 'LOANED'
                        WHEN ? = 'TQB-T4' AND RIGHT(serial_code, 2)::INTEGER = ? THEN 'MAINTENANCE'
                        ELSE 'CHARGING'
                    END,
                    charge_percent = CASE
                        WHEN RIGHT(serial_code, 2)::INTEGER <= ? THEN 100
                        WHEN serial_code IN ('PL-TC-T1-07', 'PL-D4-T1-07') THEN 64
                        WHEN ? = 'TQB-T4' AND RIGHT(serial_code, 2)::INTEGER = ? THEN 20
                        ELSE 65
                    END
                WHERE serial_code LIKE ?
                """,
                counterId, availBat, code, totalBat, availBat, code, totalBat, "PL-" + code + "-%"
        );
    }

    private String issueStaffToken() {
        String username = "it_lifecycle_lending_staff";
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
        return jsonMapper.readTree(res).get("token").asString();
    }

    private String loginUser(String username, String password) {
        byte[] res = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(res).get("token").asString();
    }

    private String issueStudentToken(String studentCode) {
        return TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentCode);
    }
}
