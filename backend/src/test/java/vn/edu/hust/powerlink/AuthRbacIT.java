package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.TestJwtHelper;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.time.fixed-instant=2026-12-03T03:00:00Z"
})
class AuthRbacIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private Clock clock;

    @AfterEach
    void cleanupStudentSessions() {
        jdbcTemplate.update("DELETE FROM app_users WHERE username = '20239991'");
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code = '20235768'");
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
        clearCache(CacheNames.BUILDINGS);
        clearCache(CacheNames.ROOMS);
    }

    @Test
    void loginMeLogoutCookieLifecycleAndStaleCookieTolerance() {
        EntityExchangeResult<byte[]> loginResult = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", securityProperties.studentBootstrapPassword()))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.expiresAt").isNotEmpty()
                .jsonPath("$.user.username").isEqualTo("20235768")
                .jsonPath("$.user.role").isEqualTo("STUDENT")
                .jsonPath("$.user.displayName").isEqualTo("Nguyen Minh Anh")
                .jsonPath("$.user.studentCode").isEqualTo("20235768")
                .returnResult();

        List<String> setCookies = Objects.requireNonNull(
                loginResult.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "Missing Set-Cookie headers");
        assertThat(setCookies).isNotEmpty();
        String sessionSetCookie = setCookies.stream()
                .filter(c -> c.startsWith(BearerAuthFilter.SESSION_COOKIE_NAME + "="))
                .findFirst()
                .orElseThrow();
        assertThat(sessionSetCookie).contains("HttpOnly").contains("SameSite=Lax").contains("Max-Age=900");
        String refreshSetCookie = setCookies.stream()
                .filter(c -> c.startsWith(BearerAuthFilter.REFRESH_COOKIE_NAME + "="))
                .findFirst()
                .orElseThrow();
        assertThat(refreshSetCookie).contains("HttpOnly").contains("Path=/api/v1/auth").contains("Max-Age=604800");
        assertThat(sessionSetCookie).doesNotContain("; Secure");

        String cookiePair = sessionSetCookie.split(";", 2)[0];
        String token = jsonMapper.readTree(loginResult.getResponseBody()).get("token").asString();
        assertThat(token.split("\\.")).hasSize(3);

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.COOKIE, cookiePair)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("20235768")
                .jsonPath("$.user.role").isEqualTo("STUDENT");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.username").isEqualTo("20235768");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", "WrongPass!"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        EntityExchangeResult<byte[]> logoutRes = restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.COOKIE, cookiePair)
                .exchange()
                .expectStatus().isNoContent()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .returnResult();

        String clearedCookie = logoutRes.getResponseHeaders().getFirst(HttpHeaders.SET_COOKIE);
        assertThat(clearedCookie).isNotNull().contains("Max-Age=0");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange()
                .expectStatus().isUnauthorized();

        // Stale or revoked cookies must NEVER block public endpoints.
        restTestClient.get().uri("/api/v1/topology/buildings")
                .header(HttpHeaders.COOKIE, cookiePair)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void dualLogoutRevokesBothBearerTokenAndSessionCookie() {
        String studentPassword = securityProperties.studentBootstrapPassword();
        EntityExchangeResult<byte[]> firstLogin = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20235768", "password", studentPassword))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        List<String> setCookies = Objects.requireNonNull(
                firstLogin.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "Missing Set-Cookie headers");
        assertThat(setCookies).isNotEmpty();
        String sessionCookie = setCookies.stream()
                .filter(c -> c.startsWith(BearerAuthFilter.SESSION_COOKIE_NAME + "="))
                .findFirst()
                .orElseThrow()
                .split(";", 2)[0];

        String secondBearerToken = loginAndGetToken("20235768", studentPassword, "STUDENT", null);

        restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + secondBearerToken)
                .header(HttpHeaders.COOKIE, sessionCookie)
                .exchange()
                .expectStatus().isNoContent();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + secondBearerToken)
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.COOKIE, sessionCookie)
                .exchange()
                .expectStatus().isUnauthorized();
    }

    @Test
    void enforcesStrictRbacMatrixAcrossStudentStaffAndAdminRoles() {
        String studentToken = loginAndGetToken(
                "20235768", securityProperties.studentBootstrapPassword(), "STUDENT", null);
        String staffToken = loginAndGetToken(
                "staff_d9", securityProperties.staffBootstrapPassword(), "STAFF", "D9-T1");
        String adminToken = loginAndGetToken(
                "admin_hust", securityProperties.adminBootstrapPassword(), "ADMIN", null);

        // Unauthenticated requests -> 401
        restTestClient.get().uri("/api/v1/auth/me").exchange().expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/admin/overview").exchange().expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/staff/loans").exchange().expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/student/active-desk").exchange().expectStatus().isUnauthorized();
        restTestClient.post().uri("/api/v1/desks/1/check-in")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20235768", "portCount", 1))
                .exchange()
                .expectStatus().isUnauthorized();

        // STUDENT role -> allowed on student routes, 403 on staff & admin routes, 403 on IDOR
        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden();
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden();
        restTestClient.get().uri("/api/v1/student/lending-status")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isOk();
        restTestClient.get().uri("/api/v1/students/20225678/lending-status")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .exchange()
                .expectStatus().isForbidden();

        // Principal-derived check-in and leave on /api/v1/student/desks without studentCode in body
        Long deskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A1'",
                Long.class
        );
        restTestClient.post().uri("/api/v1/student/desks/" + deskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("portCount", 1))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.deskCode").isEqualTo("A1");

        restTestClient.post().uri("/api/v1/student/desks/" + deskId + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of())
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("LEFT");

        // STAFF role -> allowed on staff routes, 403 on student & admin routes
        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk();
        restTestClient.get().uri("/api/v1/student/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isForbidden();
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isForbidden();

        // ADMIN role -> allowed across admin, staff, and student routes
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk();
        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk();
        restTestClient.get().uri("/api/v1/student/lending-status?studentCode=20235768")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void rejectsStudentSessionForPrivilegedOrDisabledUsersAndPreventsRoleElevationOnAuthMe() {
        for (String privilegedUsername : List.of("admin_hust", "staff_d9")) {
            restTestClient.post().uri("/api/v1/auth/student-session")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("studentCode", privilegedUsername))
                    .exchange()
                    .expectStatus().isNotFound()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

            String forgedStudentRoleToken = TestJwtHelper.forgeLegacyStudentSessionJwt(
                    tokenService, clock, jsonMapper, privilegedUsername
            );
            restTestClient.get().uri("/api/v1/auth/me")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + forgedStudentRoleToken)
                    .exchange()
                    .expectStatus().isUnauthorized()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");
        }

        String adminToken = loginAndGetToken(
                "admin_hust", securityProperties.adminBootstrapPassword(), "ADMIN", null);
        restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "20239991",
                        "password", "DisabledAcct#2026",
                        "role", "STUDENT",
                        "displayName", "Disabled Student",
                        "studentCode", "20239991",
                        "enabled", false
                ))
                .exchange()
                .expectStatus().isCreated();

        restTestClient.post().uri("/api/v1/auth/student-session")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20239991"))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");
    }

    private String loginAndGetToken(
            String username,
            String password,
            String expectedRole,
            String expectedCounterCode
    ) {
        byte[] body = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.role").isEqualTo(expectedRole)
                .returnResult()
                .getResponseBody();
        JsonNode root = jsonMapper.readTree(body);
        if (expectedCounterCode != null) {
            assertThat(root.get("user").get("counterCode").asString()).isEqualTo(expectedCounterCode);
        }
        return root.get("token").asString();
    }

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }
}
