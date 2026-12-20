package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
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
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.security.AppUserRepository;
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
    "powerlink.time.fixed-instant=2026-12-06T10:00:00Z"
})
class LendingPolicyAndWindowIT {

    private static final Instant PINNED_NOW = Instant.parse("2026-12-06T10:00:00Z");
    private static final String STUDENT_A = "20281001";
    private static final String STUDENT_B = "20281002";

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private CacheManager cacheManager;

    @AfterEach
    void cleanup() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code IN (?, ?)", STUDENT_A, STUDENT_B);
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code IN (?, ?)", STUDENT_A, STUDENT_B);
        jdbcTemplate.update(
                "UPDATE lending_settings SET allow_walk_in_unregistered_checkout = FALSE, "
                        + "max_loan_duration_minutes = 120, loan_reminder_minutes = 10, "
                        + "extension_window_minutes = 120 WHERE id = 1"
        );
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 6, total_batteries = 10, "
                        + "available_extension_cords = 5, total_extension_cords = 8 WHERE code = 'D9-T1'"
        );
        jdbcTemplate.update("""
                UPDATE battery_units
                SET status = CASE
                        WHEN RIGHT(serial_code, 2)::INTEGER <= 6 THEN 'AVAILABLE'
                        ELSE 'CHARGING'
                    END,
                    charge_percent = CASE
                        WHEN RIGHT(serial_code, 2)::INTEGER <= 6 THEN 100
                        ELSE 65
                    END
                WHERE serial_code LIKE 'PL-D9-T1-%'
                """);
        Cache countersCache = cacheManager.getCache(CacheNames.COUNTERS);
        if (countersCache != null) {
            countersCache.clear();
        }
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20281%");
    }

    @Test
    void policyEndpointSupportsNoCachePrivateEtagAndAdminDurationCeiling() {
        EntityExchangeResult<byte[]> policyRes = restTestClient.get().uri("/api/v1/lending/policy")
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
                .jsonPath("$.allowedDurationsMinutes.length()").isEqualTo(4)
                .jsonPath("$.allowedDurationsMinutes[0]").isEqualTo(30)
                .jsonPath("$.allowedDurationsMinutes[1]").isEqualTo(60)
                .jsonPath("$.allowedDurationsMinutes[2]").isEqualTo(90)
                .jsonPath("$.allowedDurationsMinutes[3]").isEqualTo(120)
                .jsonPath("$.defaultDurationMinutes").isEqualTo(120)
                .jsonPath("$.maxLoanDurationMinutes").isEqualTo(120)
                .jsonPath("$.extensionWindowMinutes").isEqualTo(120)
                .jsonPath("$.loanReminderMinutes").isEqualTo(10)
                .returnResult();

        String etag = policyRes.getResponseHeaders().getETag();
        assertThat(etag).isNotBlank().startsWith("W/\"");
        restTestClient.get().uri("/api/v1/lending/policy")
                .header(HttpHeaders.IF_NONE_MATCH, etag)
                .exchange()
                .expectStatus().isNotModified();

        // Admin lowers maxLoanDurationMinutes to 90 -> policy reflects [30, 60, 90] with fresh ETag.
        String adminToken = loginUser("admin_hust", securityProperties.adminBootstrapPassword());
        restTestClient.patch().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("maxLoanDurationMinutes", 90))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.maxLoanDurationMinutes").isEqualTo(90);

        EntityExchangeResult<byte[]> updatedPolicyRes = restTestClient.get().uri("/api/v1/lending/policy")
                .header(HttpHeaders.IF_NONE_MATCH, etag)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .jsonPath("$.allowedDurationsMinutes.length()").isEqualTo(3)
                .jsonPath("$.allowedDurationsMinutes[0]").isEqualTo(30)
                .jsonPath("$.allowedDurationsMinutes[1]").isEqualTo(60)
                .jsonPath("$.allowedDurationsMinutes[2]").isEqualTo(90)
                .jsonPath("$.defaultDurationMinutes").isEqualTo(90)
                .jsonPath("$.maxLoanDurationMinutes").isEqualTo(90)
                .returnResult();
        assertThat(updatedPolicyRes.getResponseHeaders().getETag()).isNotBlank().isNotEqualTo(etag);

        Long d9Id = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "requestedLoanMinutes", 120))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Hold with 60m -> staff checkout inherits 60m dueAt.
        EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "requestedLoanMinutes", 60))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.requestedLoanMinutes").isEqualTo(60)
                .returnResult();
        long holdId = jsonMapper.readTree(holdRes.getResponseBody()).get("holdId").asLong();

        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());
        EntityExchangeResult<byte[]> loanRes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", STUDENT_A, "counterId", d9Id, "holdId", holdId))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.requestedLoanMinutes").isEqualTo(60)
                .returnResult();
        JsonNode loanJson = jsonMapper.readTree(loanRes.getResponseBody());
        Instant checkedOutAt = Instant.parse(loanJson.get("checkedOutAt").asString());
        Instant dueAt = Instant.parse(loanJson.get("dueAt").asString());
        assertThat(Duration.between(checkedOutAt, dueAt)).isEqualTo(Duration.ofMinutes(60));
    }

    @Test
    void enforcesExactFiveMinuteBoundaryAndConcurrencyOnLoanExtension() throws InterruptedException {
        Long d9Id = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        EntityExchangeResult<byte[]> loanRes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCodeOrQr", STUDENT_B, "counterId", d9Id, "requestedLoanMinutes", 60))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        long loanId = jsonMapper.readTree(loanRes.getResponseBody()).get("loanId").asLong();

        // Narrow extension window explicitly to 5 minutes to verify exact boundary enforcement.
        jdbcTemplate.update("UPDATE lending_settings SET extension_window_minutes = 5 WHERE id = 1");

        // Exact 5:01 remaining relative to PINNED_NOW -> 409 EXTENSION_WINDOW_NOT_OPEN.
        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = ? WHERE id = ?",
                java.sql.Timestamp.from(PINNED_NOW.plusSeconds(301)),
                loanId
        );
        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "extendMinutes", 30))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("EXTENSION_WINDOW_NOT_OPEN");

        // Exact 5:00 remaining -> succeeds!
        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = ? WHERE id = ?",
                java.sql.Timestamp.from(PINNED_NOW.plusSeconds(300)),
                loanId
        );
        restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "extendMinutes", 30))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.extensionCount").isEqualTo(1);

        // Now due_at is PINNED_NOW + 35:00 -> concurrent extends with 4:00 remaining allow only 1 more (max=2).
        jdbcTemplate.update(
                "UPDATE power_loans SET due_at = ? WHERE id = ?",
                java.sql.Timestamp.from(PINNED_NOW.plusSeconds(240)),
                loanId
        );
        List<Integer> statuses = runConcurrentExtends(loanId, studentTokenB, 4);
        long okCount = statuses.stream().filter(s -> s == 200).count();
        long conflictCount = statuses.stream().filter(s -> s == 409).count();
        assertThat(okCount).isEqualTo(1L);
        assertThat(conflictCount).isEqualTo(3L);
    }

    private List<Integer> runConcurrentExtends(long loanId, String token, int count) throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(count);
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> futures = new java.util.ArrayList<>();
        Executor raceExecutor = RaceExecutors.virtualThreadPerTask("extend-race");
        for (int i = 0; i < count; i++) {
            futures.add(CompletableFuture.supplyAsync(() -> {
                ready.countDown();
                try {
                    if (!go.await(5, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("Timed out waiting for extend latch");
                    }
                } catch (InterruptedException ex) {
                    throw new IllegalStateException("Interrupted waiting for extend latch", ex);
                }
                return restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(Map.of("studentCode", STUDENT_B, "extendMinutes", 30))
                        .exchange()
                        .returnResult(byte[].class)
                        .getStatus()
                        .value();
            }, raceExecutor));
        }
        assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
        go.countDown();
        return futures.stream().map(future -> future.join()).toList();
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
}
