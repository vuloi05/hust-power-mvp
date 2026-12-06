package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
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
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.TestJwtHelper;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class AuthJwtAndGoogleIT {

    private static final String REG_STUDENT = "20249001";
    private static final String REG_EMAIL = "minh.nv249001@sis.hust.edu.vn";
    private static final String GOOGLE_EMAIL = "google.fresh@sis.hust.edu.vn";
    private static final String LINK_EMAIL = "local.link@sis.hust.edu.vn";
    private static final String LINK_STUDENT = "20249002";
    private static final String ALT_LOGIN_USERNAME = "alt_login_user";
    private static final String ALT_LOGIN_STUDENT = "20249003";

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
    private CacheManager cacheManager;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private Clock clock;

    @AfterEach
    void cleanupCreatedUsers() {
        jdbcTemplate.update(
                "DELETE FROM user_refresh_tokens WHERE user_id IN "
                        + "(SELECT id FROM app_users WHERE username IN ('staff_d9', '20235768', 'admin_hust'))"
        );
        jdbcTemplate.update(
                "UPDATE app_users SET token_version = 1 WHERE username IN ('staff_d9', '20235768', 'admin_hust')"
        );
        jdbcTemplate.update(
                "DELETE FROM power_holds WHERE student_code IN "
                        + "(SELECT student_code FROM app_users WHERE username IN (?, ?, ?) OR email IN (?, ?, ?))",
                REG_STUDENT,
                LINK_STUDENT,
                ALT_LOGIN_USERNAME,
                REG_EMAIL,
                GOOGLE_EMAIL,
                LINK_EMAIL
        );
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 6, available_extension_cords = 5 "
                        + "WHERE code = 'D9-T1'"
        );
        Cache countersCache = cacheManager.getCache(CacheNames.COUNTERS);
        if (countersCache != null) {
            countersCache.clear();
        }
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username IN (?, ?, ?) OR email IN (?, ?, ?)",
                REG_STUDENT,
                LINK_STUDENT,
                ALT_LOGIN_USERNAME,
                REG_EMAIL,
                GOOGLE_EMAIL,
                LINK_EMAIL
        );
    }

    @Test
    void quickRegisterIssuesJwtAndCookiesAndRejectsDuplicatesAndInvalidInputs() {
        EntityExchangeResult<byte[]> regRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Nguyen Van Minh",
                        "email", REG_EMAIL,
                        "password", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.username").isEqualTo(REG_STUDENT)
                .jsonPath("$.user.studentCode").isEqualTo(REG_STUDENT)
                .jsonPath("$.user.email").isEqualTo(REG_EMAIL)
                .jsonPath("$.user.role").isEqualTo("STUDENT")
                .jsonPath("$.user.authProvider").isEqualTo("LOCAL")
                .jsonPath("$.user.mustSetPassword").isEqualTo(false)
                .returnResult();

        String accessToken = jsonMapper.readTree(regRes.getResponseBody()).get("token").asString();
        assertThat(accessToken.split("\\.")).hasSize(3);

        List<String> setCookies = Objects.requireNonNull(
                regRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "Missing Set-Cookie headers");
        assertThat(setCookies).isNotEmpty();
        assertThat(setCookies.stream().anyMatch(c -> c.startsWith(BearerAuthFilter.SESSION_COOKIE_NAME + "=")))
                .isTrue();
        assertThat(setCookies.stream().anyMatch(c -> c.startsWith(BearerAuthFilter.REFRESH_COOKIE_NAME + "=")))
                .isTrue();

        // /me reflects full AuthUserView
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.email").isEqualTo(REG_EMAIL)
                .jsonPath("$.user.authProvider").isEqualTo("LOCAL")
                .jsonPath("$.user.mustSetPassword").isEqualTo(false);

        // Duplicate studentCode -> 409 DUPLICATE_USER
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Duplicate Student",
                        "email", "other@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("DUPLICATE_USER");

        // Duplicate email -> 409 DUPLICATE_USER
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20249099",
                        "displayName", "Duplicate Email",
                        "email", REG_EMAIL,
                        "password", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("DUPLICATE_USER");

        // Weak password -> 400 VALIDATION_ERROR
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20249098",
                        "displayName", "Weak Pass",
                        "password", "short"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Login with registered password works
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", REG_STUDENT, "password", "StrongPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(REG_STUDENT);
    }

    @Test
    void googleSandboxSignInRequiresFirstTimePasswordSetupThenEnablesLocalLoginAndLinksExistingStudent() {
        restTestClient.get().uri("/api/v1/auth/providers")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.googleEnabled").isEqualTo(true)
                .jsonPath("$.googleMode").isEqualTo("sandbox")
                .jsonPath("$.registrationEnabled").isEqualTo(true)
                .jsonPath("$.demoQuickLoginEnabled").isEqualTo(true);

        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "sandboxEmail", GOOGLE_EMAIL,
                        "sandboxName", "Google First Time"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.role").isEqualTo("STUDENT")
                .jsonPath("$.user.email").isEqualTo(GOOGLE_EMAIL)
                .jsonPath("$.user.authProvider").isEqualTo("GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(true)
                .returnResult();

        JsonNode googleJson = jsonMapper.readTree(googleRes.getResponseBody());
        String googleUsername = googleJson.get("user").get("username").asString();
        String initialToken = googleJson.get("token").asString();

        // Password login before setup-password must cleanly return 401 (never 500)
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", googleUsername, "password", "AnyPassword@2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Setup-password unauthenticated -> 401
        restTestClient.post().uri("/api/v1/auth/setup-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "NewSetupPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized();

        // Setup-password authenticated -> 200, upgrades to LOCAL_AND_GOOGLE, clears flag, bumps token_version
        EntityExchangeResult<byte[]> setupRes = restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + initialToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "NewSetupPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.authProvider").isEqualTo("LOCAL_AND_GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(false)
                .returnResult();

        String newToken = jsonMapper.readTree(setupRes.getResponseBody()).get("token").asString();
        assertThat(newToken).isNotEqualTo(initialToken);

        // Old token before setup-password must be rejected (token_version incremented)
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + initialToken)
                .exchange()
                .expectStatus().isUnauthorized();

        // New token works on /me
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + newToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.mustSetPassword").isEqualTo(false);

        // Local password login now succeeds
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", googleUsername, "password", "NewSetupPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(googleUsername);

        // Link Google sign-in to an existing unverified LOCAL account clears pre-created password & revokes tokens
        EntityExchangeResult<byte[]> preCreatedReg = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", LINK_STUDENT,
                        "displayName", "Local Link Student",
                        "email", LINK_EMAIL,
                        "password", "LocalPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        String preCreatedAccessToken = jsonMapper.readTree(preCreatedReg.getResponseBody()).get("token").asString();
        String preCreatedRefreshCookie = extractCookiePair(
                preCreatedReg.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", LINK_EMAIL, "sandboxName", "Ignored Name"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(LINK_STUDENT)
                .jsonPath("$.user.authProvider").isEqualTo("GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(true);

        // Pre-created local password, old JWT, and old refresh cookie must all be rejected after Google linking.
        assertLoginUnauthorized(LINK_STUDENT, "LocalPass@2026");
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + preCreatedAccessToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, preCreatedRefreshCookie)
                .exchange()
                .expectStatus().isUnauthorized();

        // Attempting Google sign-in with an admin email must be rejected with 403
        restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", "admin@hustpower.id.vn", "sandboxName", "Fake Admin"))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");
    }

    @Test
    void refreshRotatesTokensAndDetectsReuseByRevokingWholeFamily() {
        EntityExchangeResult<byte[]> loginRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Refresh Student",
                        "email", REG_EMAIL,
                        "password", "RefreshPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();

        String refreshCookie1 = extractCookiePair(
                loginRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        // First rotation succeeds -> issues refreshCookie2
        EntityExchangeResult<byte[]> refreshRes1 = restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, refreshCookie1)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.username").isEqualTo(REG_STUDENT)
                .returnResult();

        String refreshCookie2 = extractCookiePair(
                refreshRes1.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );
        assertThat(refreshCookie2).isNotEqualTo(refreshCookie1);

        // Reuse of already-rotated refreshCookie1 -> 401 AND revokes entire family
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, refreshCookie1)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Even the newer refreshCookie2 in the compromised family is now revoked -> 401
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, refreshCookie2)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");
    }

    @Test
    void supportsCorsPreflightForAllowedOriginAndBlocksDisallowedOrigin() {
        restTestClient.options().uri("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:3000")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Content-Type, Authorization")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:3000")
                .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS, "true");

        restTestClient.options().uri("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "https://evil.example.com")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .exchange()
                .expectStatus().isForbidden()
                .expectHeader().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN);
    }

    @Test
    void enforcesPersistentTokenVersionRevocationWhenDbVersionAdvances() {
        EntityExchangeResult<byte[]> regRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Versioned Student",
                        "email", REG_EMAIL,
                        "password", "VersionPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();

        String accessToken = jsonMapper.readTree(regRes.getResponseBody()).get("token").asString();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .exchange()
                .expectStatus().isOk();

        // Simulate persistent token_version bump (e.g., from another instance or DB revocation surviving restart)
        jdbcTemplate.update(
                "UPDATE app_users SET token_version = token_version + 1 WHERE username = ?",
                REG_STUDENT
        );

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");
    }

    @Test
    void staffLoginAndStudentSessionRespectIncrementedTokenVersionAfterLogout() {
        EntityExchangeResult<byte[]> staffLogin1 = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff_d9", "password", securityProperties.staffBootstrapPassword()))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String staffAccess1 = jsonMapper.readTree(staffLogin1.getResponseBody()).get("token").asString();

        restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffAccess1)
                .exchange()
                .expectStatus().isNoContent();

        Long staffVersion = jdbcTemplate.queryForObject(
                "SELECT token_version FROM app_users WHERE username = 'staff_d9'",
                Long.class
        );
        assertThat(staffVersion).isNotNull().isGreaterThanOrEqualTo(2L);

        EntityExchangeResult<byte[]> staffLogin2 = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff_d9", "password", securityProperties.staffBootstrapPassword()))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String staffAccess2 = jsonMapper.readTree(staffLogin2.getResponseBody()).get("token").asString();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffAccess2)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("staff_d9")
                .jsonPath("$.user.role").isEqualTo("STAFF");

        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffAccess2)
                .exchange()
                .expectStatus().isOk();

        EntityExchangeResult<byte[]> studentLogin1 = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", securityProperties.studentBootstrapPassword()))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String studentAccess1 = jsonMapper.readTree(studentLogin1.getResponseBody()).get("token").asString();

        restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentAccess1)
                .exchange()
                .expectStatus().isNoContent();

        Long studentVersion = jdbcTemplate.queryForObject(
                "SELECT token_version FROM app_users WHERE username = '20235768'",
                Long.class
        );
        assertThat(studentVersion).isNotNull().isGreaterThanOrEqualTo(2L);

        // Removed student-session endpoint must stay rejected; re-login with real credentials succeeds.
        restTestClient.post().uri("/api/v1/auth/student-session")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20235768"))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        EntityExchangeResult<byte[]> reloginRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", securityProperties.studentBootstrapPassword()))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String freshAccountToken = jsonMapper.readTree(reloginRes.getResponseBody()).get("token").asString();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + freshAccountToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("20235768")
                .jsonPath("$.user.role").isEqualTo("STUDENT");
    }

    @Test
    void refreshRevokesExpiredOrVersionMismatchedTokenImmediatelyWithoutDeadlock() {
        EntityExchangeResult<byte[]> regRes1 = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Expired Refresh Student",
                        "email", REG_EMAIL,
                        "password", "RefreshPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        String expiredRefreshCookie = extractCookiePair(
                regRes1.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        jdbcTemplate.update(
                "UPDATE user_refresh_tokens "
                        + "SET issued_at = NOW() - INTERVAL '10 minutes', expires_at = NOW() - INTERVAL '1 minute' "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = ?)",
                REG_STUDENT
        );

        Instant startExpired = Instant.now();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, expiredRefreshCookie)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");
        assertThat(Duration.between(startExpired, Instant.now())).isLessThan(Duration.ofSeconds(1L));

        Integer activeAfterExpired = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM user_refresh_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = ?) "
                        + "AND revoked_at IS NULL",
                Integer.class,
                REG_STUDENT
        );
        assertThat(activeAfterExpired).isZero();

        EntityExchangeResult<byte[]> regRes2 = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", LINK_STUDENT,
                        "displayName", "Version Mismatch Student",
                        "email", LINK_EMAIL,
                        "password", "RefreshPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        String mismatchRefreshCookie = extractCookiePair(
                regRes2.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        jdbcTemplate.update(
                "UPDATE app_users SET token_version = token_version + 1 WHERE username = ?",
                LINK_STUDENT
        );

        Instant startMismatch = Instant.now();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, mismatchRefreshCookie)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");
        assertThat(Duration.between(startMismatch, Instant.now())).isLessThan(Duration.ofSeconds(1L));

        Integer activeAfterMismatch = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM user_refresh_tokens "
                        + "WHERE user_id = (SELECT id FROM app_users WHERE username = ?) "
                        + "AND revoked_at IS NULL",
                Integer.class,
                LINK_STUDENT
        );
        assertThat(activeAfterMismatch).isZero();
    }

    @Test
    void rejectsOversizedGoogleSandboxNameWithValidationError() {
        restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "sandboxEmail", GOOGLE_EMAIL,
                        "sandboxName", "A".repeat(150)
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void rejectsShortTrimmedDisplayNameAndNullBytesOnRegisterWithoutTrimmingPassword() {
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20249097",
                        "displayName", " A ",
                        "email", "short.trimmed@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        List<Map<String, String>> nulPayloads = List.of(
                Map.of(
                        "studentCode", "20249097",
                        "displayName", "Minh\u0000Anh",
                        "email", "nul.name@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ),
                Map.of(
                        "studentCode", "20249097",
                        "displayName", "\u0000Minh",
                        "email", "nul.lead@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ),
                Map.of(
                        "username", "20249\u00007",
                        "studentCode", "20249097",
                        "displayName", "Valid Name",
                        "email", "nul.user@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ),
                Map.of(
                        "studentCode", "20249\u00007",
                        "displayName", "Valid Name",
                        "email", "nul.code@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ),
                Map.of(
                        "studentCode", "20249097",
                        "displayName", "Valid Name",
                        "email", "minh\u0000@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ),
                Map.of(
                        "studentCode", "20249097",
                        "displayName", "Valid Name",
                        "email", "nul.pass@sis.hust.edu.vn",
                        "password", "Strong\u0000Pass26"
                )
        );
        for (Map<String, String> payload : nulPayloads) {
            restTestClient.post().uri("/api/v1/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .exchange()
                    .expectStatus().isBadRequest()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
        }

        // Verify password leading/trailing spaces are preserved (never trimmed)
        String spacedPassword = " StrongPass@2026 ";
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "  Nguyen Minh Anh  ",
                        "email", REG_EMAIL,
                        "password", spacedPassword
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.user.displayName").isEqualTo("Nguyen Minh Anh");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", REG_STUDENT, "password", "StrongPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", REG_STUDENT, "password", spacedPassword))
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void blocksStudentSessionTokenAndRepeatCallsOnSetupPassword() {
        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", GOOGLE_EMAIL, "sandboxName", "Google Hijack Target"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode googleJson = jsonMapper.readTree(googleRes.getResponseBody());
        String googleUsername = googleJson.get("user").get("username").asString();
        String googleToken = googleJson.get("token").asString();

        String forgedStudentSessionJwt = TestJwtHelper.forgeLegacyStudentSessionJwt(
                tokenService, clock, jsonMapper, googleUsername
        );

        // /student-session endpoint is removed (404) and legacy student_session JWTs are rejected (401).
        restTestClient.post().uri("/api/v1/auth/student-session")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", googleUsername))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + forgedStudentSessionJwt)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "HijackedPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        // Genuine Google session completes first-time setup-password
        EntityExchangeResult<byte[]> setupRes = restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + googleToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "GenuinePass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String accountToken = jsonMapper.readTree(setupRes.getResponseBody()).get("token").asString();

        // Repeat /setup-password when mustSetPassword is already false -> 403 FORBIDDEN_STUDENT_SCOPE
        restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accountToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "SecondPass@2026"))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");
    }

    @Test
    void blocksStudentResourceMutationsUntilMustSetPasswordCompleted() {
        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", GOOGLE_EMAIL, "sandboxName", "Google Guard Student"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode googleJson = jsonMapper.readTree(googleRes.getResponseBody());
        String initialToken = googleJson.get("token").asString();
        String refreshCookie = extractCookiePair(
                googleRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        // Auth endpoints (me, refresh) remain allowed while mustSetPassword is true
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + initialToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.mustSetPassword").isEqualTo(true);

        EntityExchangeResult<byte[]> refreshRes = restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, refreshCookie)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String refreshedToken = jsonMapper.readTree(refreshRes.getResponseBody()).get("token").asString();

        // Resource mutations blocked with 403 FORBIDDEN_STUDENT_SCOPE before setup-password
        restTestClient.post().uri("/api/v1/student/holds")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + refreshedToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", 1L, "needExtensionCord", false))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        Long anyDeskId = jdbcTemplate.queryForObject(
                "SELECT id FROM desks WHERE has_outlet = TRUE AND status = 'AVAILABLE' ORDER BY id LIMIT 1",
                Long.class
        );
        restTestClient.post().uri("/api/v1/desks/" + anyDeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + refreshedToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("portCount", 1))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        // Completing setup-password unlocks student resource mutations
        EntityExchangeResult<byte[]> setupRes = restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + refreshedToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "UnlockedPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String unlockedToken = jsonMapper.readTree(setupRes.getResponseBody()).get("token").asString();

        EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/student/holds")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + unlockedToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", 1L, "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.status").isEqualTo("HELD")
                .returnResult();
        long holdId = jsonMapper.readTree(holdRes.getResponseBody()).get("holdId").asLong();

        restTestClient.delete().uri("/api/v1/student/holds/" + holdId)
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + unlockedToken)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void rejectsNullBytesAcrossLoginStaffLoginAndGoogleWithValidationError() {
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "2023\u00005768", "password", "NullByteTest@2026"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", "pass\u0000word"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff\u0000d9", "password", "NullByteTest@2026"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "sandboxEmail", GOOGLE_EMAIL,
                        "sandboxName", "Google\u0000User",
                        "sandboxSub", "sub-\u0000-1"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void concurrentSetupPasswordRequestsAllowOnlyOneWinnerAndPreserveWinningCredentials()
            throws IOException, InterruptedException {
        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sandboxEmail", GOOGLE_EMAIL, "sandboxName", "Google Race Student"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode googleJson = jsonMapper.readTree(googleRes.getResponseBody());
        String googleUsername = googleJson.get("user").get("username").asString();
        String initialToken = googleJson.get("token").asString();

        int threadCount = 10;
        List<String> candidatePasswords = IntStream.range(0, threadCount)
                .mapToObj(i -> "RacePass" + i + "!2026")
                .toList();
        List<SetupAttempt> attempts = executeConcurrentSetupRequests(initialToken, candidatePasswords);

        assertThat(attempts).noneMatch(a -> a.status() >= 500);
        List<SetupAttempt> winners = attempts.stream().filter(a -> a.status() == 200).toList();
        List<SetupAttempt> losers = attempts.stream().filter(a -> a.status() != 200).toList();
        assertThat(winners).hasSize(1);
        assertThat(losers).hasSize(threadCount - 1);
        assertThat(losers).allSatisfy(AuthJwtAndGoogleIT::assertSetupLoserRejected);

        SetupAttempt winner = winners.getFirst();
        assertThat(winner.refreshCookie()).startsWith(BearerAuthFilter.REFRESH_COOKIE_NAME + "=");

        // Winning password succeeds and losing passwords fail cleanly
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", googleUsername, "password", winner.password()))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.mustSetPassword").isEqualTo(false);

        losers.forEach(loser -> assertLoginUnauthorized(googleUsername, loser.password()));

        // Winning refresh cookie works (was not revoked by losing threads)
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, winner.refreshCookie())
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty();
    }

    @Test
    void loginSupportsCaseInsensitiveEmailStudentCodeAndEnforcesValidationAndDisable() {
        EntityExchangeResult<byte[]> googleRes = restTestClient.post().uri("/api/v1/auth/google")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "sandboxEmail", GOOGLE_EMAIL,
                        "sandboxName", "Google Email Login"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode googleJson = jsonMapper.readTree(googleRes.getResponseBody());
        String googleUsername = googleJson.get("user").get("username").asString();
        String initialToken = googleJson.get("token").asString();

        // Google user before setupPassword: login with email returns 401 (not 500)
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", GOOGLE_EMAIL, "password", "AnyPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        EntityExchangeResult<byte[]> setupRes = restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + initialToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "GooglePass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String setupAccessToken = jsonMapper.readTree(setupRes.getResponseBody()).get("token").asString();
        String setupRefreshCookie = extractCookiePair(
                setupRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        );

        restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + setupAccessToken)
                .header(HttpHeaders.COOKIE, setupRefreshCookie)
                .exchange()
                .expectStatus().isNoContent();

        // Login with Google email (exact lowercase)
        EntityExchangeResult<byte[]> emailLoginRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", GOOGLE_EMAIL, "password", "GooglePass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.username").isEqualTo(googleUsername)
                .jsonPath("$.user.email").isEqualTo(GOOGLE_EMAIL)
                .returnResult();
        String emailToken = jsonMapper.readTree(emailLoginRes.getResponseBody()).get("token").asString();
        assertThat(emailToken.split("\\.")).hasSize(3);
        String emailSessionCookie = extractCookiePair(
                emailLoginRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.SESSION_COOKIE_NAME
        );
        assertThat(extractCookiePair(
                emailLoginRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                BearerAuthFilter.REFRESH_COOKIE_NAME
        )).startsWith(BearerAuthFilter.REFRESH_COOKIE_NAME + "=");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.COOKIE, emailSessionCookie)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(googleUsername)
                .jsonPath("$.user.email").isEqualTo(GOOGLE_EMAIL);

        // Login with uppercase + surrounding whitespace Google email
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "  " + GOOGLE_EMAIL.toUpperCase(Locale.ROOT) + "  ",
                        "password", "GooglePass@2026"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(googleUsername);

        // Login with admin seeded email (lowercase & uppercase)
        String adminPassword = securityProperties.adminBootstrapPassword();
        EntityExchangeResult<byte[]> adminEmailRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "admin@hustpower.id.vn", "password", adminPassword))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("admin_hust")
                .jsonPath("$.user.role").isEqualTo("ADMIN")
                .returnResult();
        String adminToken = jsonMapper.readTree(adminEmailRes.getResponseBody()).get("token").asString();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "ADMIN@HUSTPOWER.ID.VN", "password", adminPassword))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("admin_hust")
                .jsonPath("$.user.role").isEqualTo("ADMIN");

        // Student created with username != studentCode can log in by studentCode until disabled
        EntityExchangeResult<byte[]> createStudentRes = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", ALT_LOGIN_USERNAME,
                        "password", "AltLoginPass@2026",
                        "role", "STUDENT",
                        "displayName", "Alt Login Student",
                        "studentCode", ALT_LOGIN_STUDENT
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.username").isEqualTo(ALT_LOGIN_USERNAME)
                .jsonPath("$.studentCode").isEqualTo(ALT_LOGIN_STUDENT)
                .returnResult();
        long createdUserId = jsonMapper.readTree(createStudentRes.getResponseBody()).get("id").asLong();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", ALT_LOGIN_STUDENT, "password", "AltLoginPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo(ALT_LOGIN_USERNAME)
                .jsonPath("$.user.studentCode").isEqualTo(ALT_LOGIN_STUDENT);

        restTestClient.patch().uri("/api/v1/admin/users/" + createdUserId)
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("enabled", false))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", ALT_LOGIN_STUDENT, "password", "AltLoginPass@2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Oversized login identifier (> 254 chars) -> 400 VALIDATION_ERROR
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "a".repeat(255), "password", "AnyPass@2026"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // 73-byte password (> BCrypt 72-byte limit, even if <= 72 chars in UTF-8) -> 400 VALIDATION_ERROR
        String seventyThreeBytePassword = "a".repeat(71) + "\u00E9";
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", REG_STUDENT,
                        "displayName", "Oversized Password Student",
                        "email", REG_EMAIL,
                        "password", seventyThreeBytePassword
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", seventyThreeBytePassword))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    private List<SetupAttempt> executeConcurrentSetupRequests(
            String initialToken,
            List<String> candidatePasswords
    ) throws IOException, InterruptedException {
        try (HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .build()) {
            httpClient.send(
                    HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/health")).GET().build(),
                    HttpResponse.BodyHandlers.discarding()
            );

            CountDownLatch readyGate = new CountDownLatch(candidatePasswords.size());
            CountDownLatch startGate = new CountDownLatch(1);
            try (SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("setup-conc-")) {
                executor.setVirtualThreads(true);
                List<CompletableFuture<SetupAttempt>> futures = new ArrayList<>(candidatePasswords.size());
                for (String candidatePassword : candidatePasswords) {
                    futures.add(CompletableFuture.supplyAsync(() -> {
                        readyGate.countDown();
                        try {
                            if (!startGate.await(5L, TimeUnit.SECONDS)) {
                                throw new IllegalStateException("Timed out waiting for startGate");
                            }
                            String payload = jsonMapper.writeValueAsString(Map.of("newPassword", candidatePassword));
                            HttpRequest req = HttpRequest.newBuilder()
                                    .uri(URI.create("http://localhost:" + port + "/api/v1/auth/setup-password"))
                                    .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + initialToken)
                                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                                    .build();
                            HttpResponse<String> response = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                            return toSetupAttempt(response, candidatePassword);
                        } catch (IOException | InterruptedException ex) {
                            throw new IllegalStateException("Concurrent setup request failed", ex);
                        }
                    }, executor));
                }
                assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
                startGate.countDown();
                CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();
                return futures.stream().map(future -> future.join()).toList();
            }
        }
    }

    private SetupAttempt toSetupAttempt(HttpResponse<String> response, String candidatePassword) {
        String code = "";
        if (response.statusCode() >= 400 && response.body() != null && !response.body().isBlank()) {
            JsonNode problem = jsonMapper.readTree(response.body());
            code = problem.hasNonNull("code") ? problem.get("code").asString() : "";
        }
        String refreshCookie = response.headers().allValues(HttpHeaders.SET_COOKIE).stream()
                .filter(c -> c.startsWith(BearerAuthFilter.REFRESH_COOKIE_NAME + "="))
                .map(c -> c.split(";", 2)[0])
                .findFirst()
                .orElse("");
        return new SetupAttempt(response.statusCode(), code, candidatePassword, refreshCookie);
    }

    private void assertLoginUnauthorized(String username, String password) {
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isUnauthorized();
    }

    private static void assertSetupLoserRejected(SetupAttempt loser) {
        if (loser.status() == 403) {
            assertThat(loser.code()).isEqualTo("FORBIDDEN_STUDENT_SCOPE");
        } else {
            assertThat(loser.status()).isEqualTo(401);
            assertThat(loser.code()).isEqualTo("UNAUTHORIZED_STAFF");
        }
    }

    private static String extractCookiePair(List<String> setCookies, String cookieName) {
        assertThat(setCookies).isNotNull();
        String full = setCookies.stream()
                .filter(c -> c.startsWith(cookieName + "="))
                .findFirst()
                .orElseThrow(() -> new AssertionError("Missing Set-Cookie " + cookieName));
        return full.split(";", 2)[0];
    }

    private record SetupAttempt(int status, String code, String password, String refreshCookie) {
    }
}
