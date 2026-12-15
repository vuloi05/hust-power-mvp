package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.RateLimitFilter;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;
import vn.edu.hust.powerlink.security.TestJwtHelper;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import({PostgresTestcontainersConfig.class, AuthAndSecurityIT.SecurityProbeControllerConfig.class})
class AuthAndSecurityIT {

    private static final String TEST_STAFF_USERNAME = "it_staff_probe";
    private static final String TEST_RL_PROBE_STAFF_USERNAME = "it_staff_rl_probe";

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private Clock clock;

    @Autowired
    private CacheManager cacheManager;

    @LocalServerPort
    private int serverPort;

    private String generatedTestStaffPassword;

    @BeforeEach
    void ensureTestStaffAccount() {
        generatedTestStaffPassword = "pw-" + UUID.randomUUID();
        StaffUserEntity staff = staffUserRepository.findByUsername(TEST_STAFF_USERNAME)
                .orElseGet(() -> new StaffUserEntity(
                        TEST_STAFF_USERNAME,
                        passwordEncoder.encode(generatedTestStaffPassword),
                        "ROLE_STAFF",
                        1L,
                        true
                ));
        staff.setPasswordHash(passwordEncoder.encode(generatedTestStaffPassword));
        staffUserRepository.save(staff);
    }

    @AfterEach
    void cleanupSecurityProbeRows() {
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '20298%' OR student_code LIKE '202298%'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "202298%");
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username IN ("
                        + "'20298801', '20298802', '20298803', 'it_deleted_admin')"
        );
        jdbcTemplate.update(
                "DELETE FROM user_refresh_tokens "
                        + "WHERE user_id IN (SELECT id FROM app_users WHERE username = '20225678')"
        );
        jdbcTemplate.update(
                "DELETE FROM staff_users WHERE username IN (?, ?)",
                TEST_STAFF_USERNAME,
                TEST_RL_PROBE_STAFF_USERNAME
        );
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 6, available_extension_cords = 5 "
                        + "WHERE code = 'D9-T1'"
        );
        Cache countersCache = cacheManager.getCache(CacheNames.COUNTERS);
        if (countersCache != null) {
            countersCache.clear();
        }
    }

    @Test
    void issuesStudentAndStaffTokensWithNoStoreAndOwaspHeaders() {
        byte[] studentBody = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "20225678",
                        "password", securityProperties.studentBootstrapPassword()
                ))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectHeader().valueEquals("Referrer-Policy", "strict-origin-when-cross-origin")
                .expectHeader().valueEquals("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
                .expectHeader().value("Content-Security-Policy", v -> assertThat(v)
                        .contains("default-src 'self'")
                        .contains("img-src 'self' data: blob: https://res.cloudinary.com")
                        .contains("worker-src 'self'")
                        .contains("base-uri 'self'")
                        .contains("form-action 'self'"))
                .expectBody()
                .jsonPath("$.user.studentCode").isEqualTo("20225678")
                .jsonPath("$.token").isNotEmpty()
                .returnResult()
                .getResponseBody();

        JsonNode studentJson = jsonMapper.readTree(studentBody);
        String studentToken = studentJson.get("token").asString();

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "bad!",
                        "displayName", "Invalid Student",
                        "email", "bad@sis.hust.edu.vn",
                        "password", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("studentCode");

        restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STAFF_USERNAME, "password", "wrong-pass"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        byte[] staffBody = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STAFF_USERNAME, "password", generatedTestStaffPassword))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.role").isEqualTo("ROLE_STAFF")
                .jsonPath("$.counterCode").isEqualTo("D9-T1")
                .jsonPath("$.token").isNotEmpty()
                .returnResult()
                .getResponseBody();

        String staffToken = jsonMapper.readTree(staffBody).get("token").asString();

        restTestClient.get().uri("/api/v1/staff/probe")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        restTestClient.get().uri("/api/v1/staff/probe")
                .header(HttpHeaders.AUTHORIZATION, "Bearer invalid.token.value")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        restTestClient.get().uri("/api/v1/staff/probe")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        restTestClient.get().uri("/api/v1/staff/probe")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody(String.class).isEqualTo("staff-ok");

        restTestClient.post().uri("/api/v1/staff/probe")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody(String.class).isEqualTo("staff-post-ok");
    }

    @Test
    void enforcesStudentHeaderValidationAndIdorScopeThroughSecurityFilterChain() {
        restTestClient.get().uri("/api/v1/students/20225678/probe-scope")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        String studentToken = issueTestStudentToken("20225678");

        restTestClient.get().uri("/api/v1/students/20225678/probe-scope")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .header("X-Student-Code", "invalid!")
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get().uri("/api/v1/students/20225678/probe-scope")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .header("X-Student-Code", "20229999")
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        restTestClient.get().uri("/api/v1/students/20225678/probe-scope")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class).isEqualTo("20225678");

        restTestClient.get().uri("/api/v1/students/20229999/probe-scope")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        byte[] staffLoginBody = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STAFF_USERNAME, "password", generatedTestStaffPassword))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        String staffToken = jsonMapper.readTree(staffLoginBody).get("token").asString();

        restTestClient.get().uri("/api/v1/students/20225678/probe-scope")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225678")
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        restTestClient.get().uri("/api/v1/nonexistent-route")
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        restTestClient.post().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isEqualTo(405)
                .expectBody()
                .jsonPath("$.code").isEqualTo("METHOD_NOT_ALLOWED");

        restTestClient.get()
                .uri(URI.create("/api/v1/students/%3Cscript%3Ealert(1)%3C%2Fscript%3E/active-desk"))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isBadRequest()
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void rejectsDirectGetErrorWithProblemDetailAndPreventsRateLimitPoisoningOrStaffBypass()
            throws IOException, InterruptedException {
        // GAP-04: direct GET /error must NOT hit BasicErrorController (status: 999); must return ProblemDetail + OWASP.
        restTestClient.get().uri("/error")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectHeader().valueEquals("Referrer-Policy", "strict-origin-when-cross-origin")
                .expectHeader().valueEquals("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
                .expectHeader().value("Content-Security-Policy", v -> assertThat(v)
                        .contains("default-src 'self'")
                        .contains("img-src 'self' data: blob: https://res.cloudinary.com")
                        .contains("worker-src 'self'")
                        .contains("base-uri 'self'")
                        .contains("form-action 'self'"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF")
                .jsonPath("$.status").isEqualTo(401);

        // GAP-10: Tomcat pre-filter rejection of %5C emits ProblemDetail + OWASP headers without HTML server info.
        HttpResponse<String> backslashRes;
        try (HttpClient rawClient = HttpClient.newHttpClient()) {
            HttpRequest backslashReq = HttpRequest.newBuilder(
                            URI.create("http://127.0.0.1:" + serverPort + "/api/v1/rooms/%5C"))
                    .GET()
                    .build();
            backslashRes = rawClient.send(backslashReq, HttpResponse.BodyHandlers.ofString());
        }
        assertThat(backslashRes.statusCode()).isEqualTo(400);
        assertThat(backslashRes.headers().firstValue("Content-Type").orElse(""))
                .contains("application/problem+json");
        assertThat(backslashRes.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
        assertThat(backslashRes.headers().firstValue("X-Frame-Options")).contains("DENY");
        assertThat(backslashRes.body()).doesNotContain("Apache Tomcat").contains("VALIDATION_ERROR");

        // GAP-01 (a): invalid Bearer + X-Student-Code: victim must NOT consume victim's WRITE bucket.
        String victimA = "20229801";
        String victimAToken = issueTestStudentToken(victimA);
        for (int i = 0; i < 3; i++) {
            restTestClient.post().uri("/api/v1/loans/999999/extend")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer invalid.forged.token")
                    .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("studentCode", victimA, "extendMinutes", 30))
                    .exchange()
                    .expectStatus().isUnauthorized();
        }
        restTestClient.post().uri("/api/v1/loans/999999/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + victimAToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", victimA, "extendMinutes", 30))
                .exchange()
                .expectStatus().isNotFound()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "59");

        // GAP-01 (b): valid student A Bearer + X-Student-Code: victimB must NOT consume victimB's WRITE bucket.
        String studentAToken = issueTestStudentToken("20229800");
        String victimB = "20229802";
        String victimBToken = issueTestStudentToken(victimB);
        for (int i = 0; i < 3; i++) {
            restTestClient.post().uri("/api/v1/loans/999999/extend")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentAToken)
                    .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimB)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("studentCode", victimB, "extendMinutes", 30))
                    .exchange()
                    .expectStatus().isForbidden();
        }
        restTestClient.post().uri("/api/v1/loans/999999/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + victimBToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", victimB, "extendMinutes", 30))
                .exchange()
                .expectStatus().isNotFound()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "59");

        // GAP-01 (c): valid staff Bearer + X-Student-Code: victimC on /api/v1/staff/** uses STAFF_WRITE (300 cap),
        // and leaves victimC's WRITE bucket untouched (59).
        // Use an isolated staff user so user-bucket state never depends on method order; the shared localhost
        // STAFF_WRITE IP bucket (cap 300) may have 0 or 1 prior call from issuesStudentAndStaffTokens... (298..299).
        String rlStaffPassword = "pw-" + UUID.randomUUID();
        StaffUserEntity rlStaff = staffUserRepository.findByUsername(TEST_RL_PROBE_STAFF_USERNAME)
                .orElseGet(() -> new StaffUserEntity(
                        TEST_RL_PROBE_STAFF_USERNAME,
                        passwordEncoder.encode(rlStaffPassword),
                        "ROLE_STAFF",
                        1L,
                        true
                ));
        rlStaff.setPasswordHash(passwordEncoder.encode(rlStaffPassword));
        staffUserRepository.save(rlStaff);
        byte[] staffBody = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_RL_PROBE_STAFF_USERNAME, "password", rlStaffPassword))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        String staffToken = jsonMapper.readTree(staffBody).get("token").asString();
        String victimC = "20229803";
        String victimCToken = issueTestStudentToken(victimC);
        restTestClient.post().uri("/api/v1/staff/probe")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimC)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING,
                        remaining -> assertThat(Integer.parseInt(remaining)).isBetween(298, 299));
        restTestClient.post().uri("/api/v1/loans/999999/extend")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + victimCToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, victimC)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", victimC, "extendMinutes", 30))
                .exchange()
                .expectStatus().isNotFound()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "59");
    }

    private String issueTestStudentToken(String studentCode) {
        return TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentCode);
    }

    @Test
    void returns406And415ProblemDetailAndRejectsTraceWithOwaspHeadersAndNoStore()
            throws IOException, InterruptedException {
        // GAP-16: Accept: text/html on JSON endpoint returns 406 application/problem+json + 5/5 OWASP headers.
        restTestClient.get().uri("/api/v1/topology/buildings")
                .header(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE)
                .exchange()
                .expectStatus().isEqualTo(406)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectHeader().valueEquals("Referrer-Policy", "strict-origin-when-cross-origin")
                .expectHeader().valueEquals("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
                .expectHeader().value("Content-Security-Policy", v -> assertThat(v)
                        .contains("default-src 'self'")
                        .contains("img-src 'self' data: blob: https://res.cloudinary.com")
                        .contains("worker-src 'self'")
                        .contains("base-uri 'self'")
                        .contains("form-action 'self'"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("NOT_ACCEPTABLE")
                .jsonPath("$.status").isEqualTo(406);

        // GAP-16: Content-Type: text/plain on JSON POST endpoint returns 415 application/problem+json + 5/5 OWASP.
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.TEXT_PLAIN)
                .body("username=20225678")
                .exchange()
                .expectStatus().isEqualTo(415)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectHeader().valueEquals("Referrer-Policy", "strict-origin-when-cross-origin")
                .expectHeader().valueEquals("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
                .expectHeader().value("Content-Security-Policy", v -> assertThat(v)
                        .contains("default-src 'self'")
                        .contains("img-src 'self' data: blob: https://res.cloudinary.com")
                        .contains("worker-src 'self'")
                        .contains("base-uri 'self'")
                        .contains("form-action 'self'"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNSUPPORTED_MEDIA_TYPE")
                .jsonPath("$.status").isEqualTo(415);

        // GAP-17: TRACE on any path returns 405 ProblemDetail + 5/5 OWASP headers + Cache-Control: no-store.
        try (HttpClient rawClient = HttpClient.newHttpClient()) {
            for (String path : new String[] {
                "/api/health",
                "/api/v1/topology/buildings",
                "/error"
            }) {
                HttpRequest traceReq = HttpRequest.newBuilder(
                                URI.create("http://127.0.0.1:" + serverPort + path))
                        .method("TRACE", HttpRequest.BodyPublishers.noBody())
                        .build();
                HttpResponse<String> traceRes = rawClient.send(traceReq, HttpResponse.BodyHandlers.ofString());
                assertThat(traceRes.statusCode()).isEqualTo(405);
                assertThat(traceRes.headers().firstValue("Content-Type").orElse(""))
                        .contains("application/problem+json");
                assertThat(traceRes.headers().firstValue("Cache-Control").orElse(""))
                        .contains("no-store");
                assertThat(traceRes.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
                assertThat(traceRes.headers().firstValue("X-Frame-Options")).contains("DENY");
                assertThat(traceRes.headers().firstValue("Referrer-Policy"))
                        .contains("strict-origin-when-cross-origin");
                assertThat(traceRes.headers().firstValue("Permissions-Policy"))
                        .contains("camera=(self), microphone=(), geolocation=()");
                assertThat(traceRes.headers().firstValue("Content-Security-Policy").orElse(""))
                        .contains("default-src 'self'");
                assertThat(traceRes.body())
                        .contains("METHOD_NOT_ALLOWED")
                        .doesNotContain("\"error\":\"Method Not Allowed\"");
            }
        }
    }

    @Test
    void rejectsDeletedAppUsersJwtImmediatelyAndEnforcesHoldIdorProtection() {
        String registeredToken = TestStudentAuthHelper.registerVerifyAndLoginStudent(
                restTestClient,
                jsonMapper,
                "20298801",
                "delprobe20298801@sis.hust.edu.vn",
                "Deleted User Probe",
                "StrongProbe@2026"
        ).accessToken();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + registeredToken)
                .exchange()
                .expectStatus().isOk();

        // Deleting the backing app_users row must invalidate the active JWT immediately with zero cache lag.
        jdbcTemplate.update("DELETE FROM app_users WHERE username = '20298801'");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + registeredToken)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        // Deleted admin account JWT must immediately return 401 on /api/v1/admin/overview.
        jdbcTemplate.update("""
                INSERT INTO app_users (
                    username, password_hash, role, display_name, enabled, auth_provider, token_version
                )
                VALUES ('it_deleted_admin', 'unused', 'ROLE_ADMIN', 'Temp Admin', TRUE, 'LOCAL', 1)
                """);
        String tempAdminJwt = tokenService.issueAdminToken("it_deleted_admin", "Temp Admin").token();
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tempAdminJwt)
                .exchange()
                .expectStatus().isOk();

        jdbcTemplate.update("DELETE FROM app_users WHERE username = 'it_deleted_admin'");
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tempAdminJwt)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        // Forged student_session JWT for a staff_users username must be rejected even in test/demo mode.
        String forgedStaffAsStudent = TestJwtHelper.forgeLegacyStudentSessionJwt(
                tokenService, clock, jsonMapper, TEST_STAFF_USERNAME
        );
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + forgedStaffAsStudent)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        // IDOR check: Student B cannot cancel Student A's hold.
        Long d9CounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        String studentAToken = issueTestStudentToken("20298802");
        String studentBToken = issueTestStudentToken("20298803");
        byte[] holdBody = restTestClient.post().uri("/api/v1/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentAToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterId", d9CounterId, "studentCode", "20298802", "needExtensionCord", false))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long holdId = jsonMapper.readTree(holdBody).get("holdId").asLong();

        restTestClient.delete().uri("/api/v1/holds/" + holdId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentBToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        restTestClient.delete().uri("/api/v1/holds/" + holdId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentAToken)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void rejectsRemovedStudentSessionEndpointAndStudentSessionJwt() {
        restTestClient.post().uri("/api/v1/auth/student-session")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20225678"))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        String realStudentToken = issueTestStudentToken("20225678");
        restTestClient.post().uri("/api/v1/auth/student-session")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + realStudentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20225678"))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        String legacyStudentSessionJwt = TestJwtHelper.forgeLegacyStudentSessionJwt(
                tokenService, clock, jsonMapper, "20225678"
        );
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + legacyStudentSessionJwt)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");
    }

    @Test
    void sessionProbeReturns200ForGuestsAndReadOnlyRefreshCheckWhileKeepingMeAndRefreshStrict() {
        restTestClient.get().uri("/api/v1/auth/session")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.authenticated").isEqualTo(false)
                .jsonPath("$.canRefresh").isEqualTo(false)
                .jsonPath("$.user").isEmpty();

        EntityExchangeResult<byte[]> loginRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "20225678",
                        "password", securityProperties.studentBootstrapPassword()
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String sessionCookie = extractCookiePair(loginRes.getResponseHeaders(), BearerAuthFilter.SESSION_COOKIE_NAME);
        String refreshCookie = extractCookiePair(loginRes.getResponseHeaders(), BearerAuthFilter.REFRESH_COOKIE_NAME);

        // Valid session cookie -> authenticated=true, canRefresh=true, user populated.
        restTestClient.get().uri("/api/v1/auth/session")
                .header(HttpHeaders.COOKIE, sessionCookie)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.authenticated").isEqualTo(true)
                .jsonPath("$.canRefresh").isEqualTo(true)
                .jsonPath("$.user.studentCode").isEqualTo("20225678");

        // Stale/invalid session cookie + valid refresh cookie -> 200 { authenticated: false, canRefresh: true }.
        String staleAndRefreshCookies = BearerAuthFilter.SESSION_COOKIE_NAME
                + "=stale.invalid.jwt; " + refreshCookie;
        restTestClient.get().uri("/api/v1/auth/session")
                .header(HttpHeaders.COOKIE, staleAndRefreshCookies)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.authenticated").isEqualTo(false)
                .jsonPath("$.canRefresh").isEqualTo(true)
                .jsonPath("$.user").isEmpty();

        // Session probe did NOT rotate/revoke refresh token -> POST /api/v1/auth/refresh still succeeds once.
        EntityExchangeResult<byte[]> refreshRes = restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, refreshCookie)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.studentCode").isEqualTo("20225678")
                .returnResult();
        String rotatedRefreshCookie =
                extractCookiePair(refreshRes.getResponseHeaders(), BearerAuthFilter.REFRESH_COOKIE_NAME);

        // Already-rotated refresh cookie -> 200 { authenticated: false, canRefresh: false }.
        restTestClient.get().uri("/api/v1/auth/session")
                .header(HttpHeaders.COOKIE, refreshCookie)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.authenticated").isEqualTo(false)
                .jsonPath("$.canRefresh").isEqualTo(false)
                .jsonPath("$.user").isEmpty();

        // Logout revokes the rotated refresh token cleanly.
        restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.COOKIE, rotatedRefreshCookie)
                .exchange()
                .expectStatus().isNoContent();

        // Security preservation: /auth/me and /auth/refresh strictly return 401 when unauthenticated/invalid.
        restTestClient.get().uri("/api/v1/auth/me")
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, rotatedRefreshCookie)
                .exchange()
                .expectStatus().isUnauthorized();
    }

    private static String extractCookiePair(HttpHeaders headers, String cookieName) {
        List<String> cookies = Objects.requireNonNull(headers.get(HttpHeaders.SET_COOKIE));
        for (String header : cookies) {
            if (header.startsWith(cookieName + "=")) {
                int semi = header.indexOf(';');
                return semi >= 0 ? header.substring(0, semi) : header;
            }
        }
        throw new AssertionError("Missing Set-Cookie " + cookieName);
    }

    @Test
    void allowsCorsPreflightForBothLocalhostAndLoopbackIpDefaults() {
        for (String origin : java.util.List.of(
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                "http://localhost:5173",
                "http://127.0.0.1:5173"
        )) {
            restTestClient.options().uri("/api/v1/auth/login")
                    .header(HttpHeaders.ORIGIN, origin)
                    .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                    .exchange()
                    .expectStatus().isOk()
                    .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        }
    }

    @Test
    void returnsProblemDetailWithoutWhitelabelOrStackTraceOnUnhandledErrors() {
        byte[] notFoundBytes = restTestClient.get().uri("/api/v1/nonexistent-ui-page-r26")
                .header(HttpHeaders.ACCEPT, "text/html,application/xhtml+xml")
                .exchange()
                .expectStatus().isNotFound()
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().value(HttpHeaders.CONTENT_TYPE,
                        ct -> assertThat(ct).doesNotContain("text/html"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND")
                .jsonPath("$.status").isEqualTo(404)
                .returnResult()
                .getResponseBody();
        String notFoundBody = new String(Objects.requireNonNull(notFoundBytes), StandardCharsets.UTF_8);
        assertThat(notFoundBody)
                .contains("RESOURCE_NOT_FOUND")
                .doesNotContain("<html", "Whitelabel Error Page", "<body>");

        byte[] deniedRootBytes = restTestClient.get().uri("/nonexistent-ui-page-r26")
                .header(HttpHeaders.ACCEPT, "text/html,application/xhtml+xml")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().value(HttpHeaders.CONTENT_TYPE,
                        ct -> assertThat(ct).doesNotContain("text/html"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF")
                .returnResult()
                .getResponseBody();
        String deniedRootBody = new String(
                Objects.requireNonNull(deniedRootBytes),
                StandardCharsets.UTF_8
        );
        assertThat(deniedRootBody)
                .doesNotContain("<html", "Whitelabel Error Page", "<body>");

        byte[] internalErrorBytes = restTestClient.get().uri("/api/v1/probe/unhandled-error")
                .exchange()
                .expectStatus().isEqualTo(500)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().valueEquals("X-Content-Type-Options", "nosniff")
                .expectHeader().valueEquals("X-Frame-Options", "DENY")
                .expectBody()
                .jsonPath("$.code").isEqualTo("INTERNAL_ERROR")
                .jsonPath("$.status").isEqualTo(500)
                .returnResult()
                .getResponseBody();
        String internalErrorBody = new String(
                Objects.requireNonNull(internalErrorBytes),
                StandardCharsets.UTF_8
        );
        assertThat(internalErrorBody)
                .contains("INTERNAL_ERROR")
                .doesNotContain(
                        "r26-internal-sql-leak-marker",
                        "IllegalStateException",
                        "RuntimeException",
                        "at vn.edu.hust",
                        "Whitelabel Error Page",
                        "<html"
                );
    }

    @TestConfiguration(proxyBeanMethods = false)
    @RestController
    static class SecurityProbeControllerConfig {

        private final StudentIdentityResolver resolver;

        SecurityProbeControllerConfig(StudentIdentityResolver resolver) {
            this.resolver = resolver;
        }

        @GetMapping("/api/v1/staff/probe")
        String staffGetProbe() {
            return "staff-ok";
        }

        @PostMapping("/api/v1/staff/probe")
        String staffPostProbe() {
            return "staff-post-ok";
        }

        @GetMapping("/api/v1/students/{studentCode}/probe-scope")
        String studentScopeProbe(
                @PathVariable String studentCode,
                HttpServletRequest request,
                Authentication authentication
        ) {
            return resolver.assertStudentScope(request, authentication, studentCode);
        }

        @GetMapping("/api/v1/probe/unhandled-error")
        String unhandledErrorProbe() {
            throw new IllegalStateException("r26-internal-sql-leak-marker");
        }
    }
}
