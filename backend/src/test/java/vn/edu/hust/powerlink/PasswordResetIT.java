package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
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
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class PasswordResetIT {

    private static final String TEST_STUDENT = "20249501";
    private static final String TEST_EMAIL = "reset.it249501@sis.hust.edu.vn";
    private static final String GOOGLE_EMAIL = "google.reset@sis.hust.edu.vn";

    @LocalServerPort
    private int port;

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @BeforeEach
    void cleanBefore() {
        cleanupState();
    }

    @AfterEach
    void cleanupState() {
        String studentHash = passwordEncoder.encode(securityProperties.studentBootstrapPassword());
        String staffHash = passwordEncoder.encode(securityProperties.staffBootstrapPassword());
        jdbcTemplate.update("DELETE FROM password_reset_tokens WHERE user_id IN "
                + "(SELECT id FROM app_users WHERE username IN (?, '20235768', 'counter_staff') "
                + "OR email IN (?, ?))",
                TEST_STUDENT, TEST_EMAIL, GOOGLE_EMAIL);
        jdbcTemplate.update("DELETE FROM user_refresh_tokens WHERE user_id IN "
                + "(SELECT id FROM app_users WHERE username IN (?, '20235768', 'counter_staff') "
                + "OR email IN (?, ?))",
                TEST_STUDENT, TEST_EMAIL, GOOGLE_EMAIL);
        jdbcTemplate.update(
                "UPDATE app_users SET password_hash = ?, token_version = 1, must_set_password = FALSE "
                        + "WHERE username = '20235768'",
                studentHash
        );
        jdbcTemplate.update(
                "UPDATE app_users SET password_hash = ?, token_version = 1 WHERE username = 'counter_staff'",
                staffHash
        );
        jdbcTemplate.update(
                "UPDATE staff_users SET password_hash = ? WHERE username = 'counter_staff'",
                staffHash
        );
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username = ? OR email IN (?, ?)",
                TEST_STUDENT, TEST_EMAIL, GOOGLE_EMAIL
        );
    }

    @Test
    void endToEndPasswordResetByStudentCodeAndCaseInsensitiveEmailRevokesAllPriorSessions() {
        EntityExchangeResult<byte[]> regRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", TEST_STUDENT,
                        "displayName", "Reset Lifecycle Student",
                        "email", TEST_EMAIL,
                        "password", "InitialPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();

        String oldAccessToken = jsonMapper.readTree(regRes.getResponseBody()).get("token").asString();
        String oldRefreshCookie = extractCookiePair(
                regRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        // Request reset using uppercase email to verify case-insensitive resolution
        EntityExchangeResult<byte[]> forgotRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.ACCEPT_LANGUAGE, "vi")
                .body(Map.of("identifier", TEST_EMAIL.toUpperCase(Locale.ROOT)))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.expiresInMinutes").isEqualTo(15)
                .jsonPath("$.deliveryMode").isEqualTo("sandbox")
                .jsonPath("$.sandboxPreviewCode").isNotEmpty()
                .returnResult();

        String previewCode = jsonMapper.readTree(forgotRes.getResponseBody()).get("sandboxPreviewCode").asString();
        assertThat(previewCode).hasSize(8);

        String storedHash = jdbcTemplate.queryForObject(
                "SELECT token_hash FROM password_reset_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = ?) AND used_at IS NULL",
                String.class,
                TEST_STUDENT
        );
        assertThat(storedHash).isNotNull().hasSize(64).isNotEqualTo(previewCode);

        // Reset password with leading/trailing spaces preserved
        String newSpacedPassword = "  UpdatedPass@2026  ";
        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.ACCEPT_LANGUAGE, "vi")
                .body(Map.of(
                        "identifier", TEST_STUDENT,
                        "code", previewCode.toLowerCase(Locale.ROOT),
                        "newPassword", newSpacedPassword
                ))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.reset").isEqualTo(true);

        // Prior access token and refresh cookie are immediately revoked
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + oldAccessToken)
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, oldRefreshCookie)
                .exchange()
                .expectStatus().isUnauthorized();

        Integer activeRefreshCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM user_refresh_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = ?) AND revoked_at IS NULL",
                Integer.class,
                TEST_STUDENT
        );
        assertThat(activeRefreshCount).isZero();

        Long tokenVersion = jdbcTemplate.queryForObject(
                "SELECT token_version FROM app_users WHERE username = ?",
                Long.class,
                TEST_STUDENT
        );
        assertThat(tokenVersion).isEqualTo(2L);

        // Old password and trimmed password fail; exact newSpacedPassword succeeds
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STUDENT, "password", "InitialPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STUDENT, "password", newSpacedPassword.trim()))
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STUDENT, "password", newSpacedPassword))
                .exchange()
                .expectStatus().isOk();

        // Reusing already-used code fails with 400 INVALID_RESET_CODE
        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", TEST_STUDENT,
                        "code", previewCode,
                        "newPassword", "AnotherPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_RESET_CODE");
    }

    @Test
    void persistsFailedAttemptsViaRequiresNewAndLocksAfterFiveAttempts() {
        EntityExchangeResult<byte[]> forgotRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "20235768"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String validCode = jsonMapper.readTree(forgotRes.getResponseBody()).get("sandboxPreviewCode").asString();

        for (int attempt = 1; attempt <= 2; attempt++) {
            restTestClient.post().uri("/api/v1/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .header(HttpHeaders.ACCEPT_LANGUAGE, "ja")
                    .body(Map.of(
                            "identifier", "20235768",
                            "code", "WRONG00" + attempt,
                            "newPassword", "StrongPass@2026"
                    ))
                    .exchange()
                    .expectStatus().isBadRequest()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("INVALID_RESET_CODE");
        }

        Integer persistedAttempts = jdbcTemplate.queryForObject(
                "SELECT attempts FROM password_reset_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = '20235768') "
                        + "AND used_at IS NULL",
                Integer.class
        );
        assertThat(persistedAttempts).isEqualTo(2);

        for (int attempt = 3; attempt <= 5; attempt++) {
            restTestClient.post().uri("/api/v1/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of(
                            "identifier", "20235768",
                            "code", "WRONG00" + attempt,
                            "newPassword", "StrongPass@2026"
                    ))
                    .exchange()
                    .expectStatus().isBadRequest()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("INVALID_RESET_CODE");
        }

        Integer remainingActive = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM password_reset_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = '20235768') "
                        + "AND used_at IS NULL",
                Integer.class
        );
        assertThat(remainingActive).isZero();

        // Even the valid code is now rejected because token was locked out after 5 attempts
        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", "20235768",
                        "code", validCode,
                        "newPassword", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_RESET_CODE");
    }

    @Test
    void googleOnlyAccountResetUpgradesAuthProviderAndClearsMustSetPassword() {
        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", GOOGLE_EMAIL, "sandboxName", "Google Reset Student"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.authProvider").isEqualTo("GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(true)
                .returnResult();

        String googleUsername = jsonMapper.readTree(googleRes.getResponseBody()).get("user").get("username").asString();

        EntityExchangeResult<byte[]> forgotRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", GOOGLE_EMAIL))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String code = jsonMapper.readTree(forgotRes.getResponseBody()).get("sandboxPreviewCode").asString();

        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", GOOGLE_EMAIL,
                        "code", code,
                        "newPassword", "GoogleNowLocal@2026"
                ))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", googleUsername, "password", "GoogleNowLocal@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.authProvider").isEqualTo("LOCAL_AND_GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(false);
    }

    @Test
    void syncsStaffUsersPasswordHashWhenResettingLegacyStaffAccount() {
        restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "admin_hust"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.sandboxPreviewCode").isEmpty();

        restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "counter_staff"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.sandboxPreviewCode").isEmpty();

        String code = "STAFF001";
        jdbcTemplate.update(
                "UPDATE password_reset_tokens SET token_hash = ? "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = 'counter_staff') "
                        + "AND used_at IS NULL",
                vn.edu.hust.powerlink.security.TokenService.sha256Hex(code)
        );

        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", "counter_staff",
                        "code", code,
                        "newPassword", "NewStaffPass@2026"
                ))
                .exchange()
                .expectStatus().isOk();

        String appHash = jdbcTemplate.queryForObject(
                "SELECT password_hash FROM app_users WHERE username = 'counter_staff'", String.class);
        String legacyStaffHash = jdbcTemplate.queryForObject(
                "SELECT password_hash FROM staff_users WHERE username = 'counter_staff'", String.class);
        assertThat(legacyStaffHash).isEqualTo(appHash);

        restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "counter_staff", "password", "NewStaffPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty();
    }

    @Test
    void enforcesAntiEnumerationAndRejectsNullBytesAndExpiredTokens() {
        EntityExchangeResult<byte[]> unknownRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .body(Map.of("identifier", "does.not.exist@sis.hust.edu.vn"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.sandboxPreviewCode").doesNotExist()
                .returnResult();
        JsonNode unknownJson = jsonMapper.readTree(unknownRes.getResponseBody());

        EntityExchangeResult<byte[]> knownRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .body(Map.of("identifier", "20235768"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode knownJson = jsonMapper.readTree(knownRes.getResponseBody());
        assertThat(unknownJson.get("message").asString()).isEqualTo(knownJson.get("message").asString());

        String code = knownJson.get("sandboxPreviewCode").asString();
        jdbcTemplate.update(
                "UPDATE password_reset_tokens SET created_at = NOW() - INTERVAL '20 minutes', "
                        + "expires_at = NOW() - INTERVAL '5 minutes' "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = '20235768')"
        );
        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", "20235768",
                        "code", code,
                        "newPassword", "ExpiredPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_RESET_CODE");

        restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "2023\u00005768"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void allowsExactlyOneSuccessWhenConcurrentThreadsRaceWithSameResetCode() throws InterruptedException {
        EntityExchangeResult<byte[]> forgotRes = restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "20235768"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String code = jsonMapper.readTree(forgotRes.getResponseBody()).get("sandboxPreviewCode").asString();

        int threadCount = 16;
        URI resetUri = URI.create("http://localhost:" + port + "/api/v1/auth/reset-password");
        String payload = jsonMapper.writeValueAsString(Map.of(
                "identifier", "20235768",
                "code", code,
                "newPassword", "RaceWinner@2026"
        ));
        List<Integer> statuses = executeConcurrentResetRequests(resetUri, payload, threadCount);
        long successCount = statuses.stream().filter(s -> s == 200).count();
        long rejectedCount = statuses.stream().filter(s -> s == 400).count();
        assertThat(successCount).isEqualTo(1L);
        assertThat(rejectedCount).isEqualTo(threadCount - 1L);

        List<String> explainPlan = jdbcTemplate.queryForList(
                "EXPLAIN (ANALYZE, BUFFERS) "
                        + "SELECT id, token_hash, expires_at, attempts, max_attempts "
                        + "FROM password_reset_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = '20235768') "
                        + "AND used_at IS NULL "
                        + "ORDER BY created_at DESC, id DESC",
                String.class
        );
        assertThat(explainPlan).isNotEmpty();
    }

    private static List<Integer> executeConcurrentResetRequests(URI resetUri, String payload, int count)
            throws InterruptedException {
        try (HttpClient client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5L))
                .build()) {
            List<HttpRequest> requests = new ArrayList<>(count);
            for (int i = 0; i < count; i++) {
                requests.add(HttpRequest.newBuilder(resetUri)
                        .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                        .POST(HttpRequest.BodyPublishers.ofString(payload))
                        .build());
            }
            CountDownLatch readyGate = new CountDownLatch(count);
            CountDownLatch startGate = new CountDownLatch(1);
            try (SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("pwd-reset-conc-")) {
                executor.setVirtualThreads(true);
                List<CompletableFuture<HttpResponse<String>>> futures = requests.stream()
                        .map(req -> CompletableFuture.supplyAsync(() -> {
                            readyGate.countDown();
                            try {
                                if (!startGate.await(5L, TimeUnit.SECONDS)) {
                                    throw new IllegalStateException("Timed out waiting for startGate");
                                }
                                return client.send(req, HttpResponse.BodyHandlers.ofString());
                            } catch (IOException | InterruptedException ex) {
                                throw new IllegalStateException("Concurrent reset request failed", ex);
                            }
                        }, executor))
                        .toList();
                assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
                startGate.countDown();
                CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();
                return futures.stream().map(future -> future.join().statusCode()).toList();
            }
        }
    }

    private static String extractCookiePair(List<String> setCookieHeaders, String cookieName) {
        if (setCookieHeaders == null) {
            return "";
        }
        for (String header : setCookieHeaders) {
            if (header.startsWith(cookieName + "=")) {
                int semi = header.indexOf(';');
                return semi > 0 ? header.substring(0, semi) : header;
            }
        }
        return "";
    }
}
