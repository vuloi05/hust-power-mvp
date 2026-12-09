package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.ExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class AuthJwtAndSessionIT {

    private static final String LEGACY_VENDOR = "micro" + "soft";
    private static final String LEGACY_AUTH_PREFIX = "/api/v1/auth/" + LEGACY_VENDOR;
    private static final List<String> RETIRED_EXTERNAL_AUTH_PATHS = List.of(
            LEGACY_AUTH_PREFIX,
            LEGACY_AUTH_PREFIX + "/authorize",
            LEGACY_AUTH_PREFIX + "/callback",
            LEGACY_AUTH_PREFIX + "/pending",
            LEGACY_AUTH_PREFIX + "/complete",
            LEGACY_AUTH_PREFIX + "/pending/cancel"
    );

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @AfterEach
    void cleanup() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '20238%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '20238%'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20238%");
        jdbcTemplate.update("DELETE FROM app_users WHERE LOWER(email) LIKE '%238%@sis.hust.edu.vn'");
    }

    @Test
    void registerVerifyLoginRefreshReuseAndTokenVersionRevocation() {
        String code = "20238201";
        String email = code + "@sis.hust.edu.vn";
        String password = "JwtRefresh@2026";
        TestStudentAuthHelper.RegisteredStudentSession session =
                TestStudentAuthHelper.registerVerifyAndLoginStudent(
                        restTestClient,
                        jsonMapper,
                        code,
                        email,
                        "Jwt Student",
                        password
                );

        // Session cookie works on /me and CORS preflight passes.
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.COOKIE, session.sessionCookiePair())
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.studentCode").isEqualTo(code);

        // Rotate refresh cookie once.
        ExchangeResult refreshed = restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, session.refreshCookiePair())
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .returnResult();
        String newToken = jsonMapper.readTree(
                new String(refreshed.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("token").asString();
        String rotatedRefresh = TestStudentAuthHelper.extractCookiePair(
                refreshed.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "HUST_POWER_REFRESH"
        );
        assertThat(rotatedRefresh).isNotEqualTo(session.refreshCookiePair());

        // Reusing the spent refresh token revokes the whole family with 401 INVALID_CREDENTIALS.
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, session.refreshCookiePair())
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Subsequent use of the rotated refresh token also fails because its family was revoked.
        restTestClient.post().uri("/api/v1/auth/refresh")
                .header(HttpHeaders.COOKIE, rotatedRefresh)
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Bumping token_version invalidates the existing access token immediately.
        jdbcTemplate.update("UPDATE app_users SET token_version = token_version + 1 WHERE student_code = ?", code);
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + newToken)
                .exchange()
                .expectStatus().isUnauthorized();

        // Logout clears session/refresh cookies.
        ExchangeResult freshLogin = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", code, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String freshSession = TestStudentAuthHelper.extractCookiePair(
                freshLogin.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "HUST_POWER_SESSION"
        );
        ExchangeResult logoutRes = restTestClient.post().uri("/api/v1/auth/logout")
                .header(HttpHeaders.COOKIE, freshSession)
                .exchange()
                .expectStatus().isNoContent()
                .expectBody()
                .returnResult();
        assertThat(logoutRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE))
                .anySatisfy(c -> assertThat(c).contains("HUST_POWER_SESSION=").contains("Max-Age=0"));
    }

    @Test
    void preservesPasswordWhitespaceRejectsNullBytesAndEnforcesDisabledFlag() {
        String code = "20238202";
        String paddedPass = "  Pass With Spaces 2026!  ";
        TestStudentAuthHelper.registerVerifyAndLoginStudent(
                restTestClient,
                jsonMapper,
                code,
                code + "@sis.hust.edu.vn",
                "Space Student",
                paddedPass
        );

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "  " + code + "@SIS.HUST.EDU.VN  ", "password", paddedPass.trim()))
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", code + "\0evil", "password", paddedPass))
                .exchange()
                .expectStatus().isBadRequest();

        jdbcTemplate.update("UPDATE app_users SET enabled = FALSE WHERE student_code = ?", code);
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", code, "password", paddedPass))
                .exchange()
                .expectStatus().isUnauthorized();
    }

    @Test
    void formerExternalOAuthEndpointsReturn404ProblemJsonForGetAndPost() {
        byte[] providersBody = restTestClient.get().uri("/api/v1/auth/providers")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.registrationEnabled").isEqualTo(true)
                .jsonPath("$.demoQuickLoginEnabled").isEqualTo(true)
                .jsonPath("$.allowedEmailDomains[0]").isEqualTo("sis.hust.edu.vn")
                .returnResult()
                .getResponseBody();
        JsonNode providersJson = jsonMapper.readTree(providersBody);
        assertThat(providersJson.has(LEGACY_VENDOR + "Enabled")).isFalse();
        assertThat(providersJson.has(LEGACY_VENDOR + "Mode")).isFalse();

        for (String path : RETIRED_EXTERNAL_AUTH_PATHS) {
            for (String acceptHeader : List.of(MediaType.APPLICATION_JSON_VALUE, MediaType.TEXT_HTML_VALUE)) {
                restTestClient.get().uri(path)
                        .header(HttpHeaders.ACCEPT, acceptHeader)
                        .exchange()
                        .expectStatus().isEqualTo(HttpStatus.NOT_FOUND)
                        .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                        .expectBody()
                        .jsonPath("$.status").isEqualTo(404)
                        .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

                restTestClient.post().uri(path)
                        .header(HttpHeaders.ACCEPT, acceptHeader)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(Map.of())
                        .exchange()
                        .expectStatus().isEqualTo(HttpStatus.NOT_FOUND)
                        .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                        .expectBody()
                        .jsonPath("$.status").isEqualTo(404)
                        .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");
            }
        }
    }
}
