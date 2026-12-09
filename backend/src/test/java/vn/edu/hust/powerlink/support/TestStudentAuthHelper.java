package vn.edu.hust.powerlink.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.security.AppUserAccountView;
import vn.edu.hust.powerlink.security.AppUserEntity;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.TokenService;

public final class TestStudentAuthHelper {

    private static final String DUMMY_BCRYPT =
            "$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G";

    private TestStudentAuthHelper() {
    }

    public static String ensureStudentAndIssueToken(
            AppUserRepository appUserRepository,
            TokenService tokenService,
            String studentCode
    ) {
        AppUserAccountView account = appUserRepository.findAccountByUsername(studentCode)
                .orElseGet(() -> {
                    Instant now = Instant.now();
                    AppUserEntity entity = new AppUserEntity(
                            studentCode,
                            DUMMY_BCRYPT,
                            TokenService.ROLE_STUDENT,
                            "Test Student " + studentCode,
                            studentCode,
                            null,
                            true,
                            now,
                            now
                    );
                    entity.setEmail(studentCode + "@sis.hust.edu.vn");
                    entity.setEmailVerified(true);
                    entity.setEmailVerifiedAt(now);
                    appUserRepository.saveAndFlush(entity);
                    return appUserRepository.findAccountByUsername(studentCode).orElseThrow();
                });
        return tokenService.issueAccessToken(account).token();
    }

    public static RegisteredStudentSession registerVerifyAndLoginStudent(
            RestTestClient restTestClient,
            JsonMapper jsonMapper,
            String studentCode,
            String email,
            String displayName,
            String password
    ) {
        EntityExchangeResult<byte[]> regRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", studentCode,
                        "displayName", displayName,
                        "email", email,
                        "password", password
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().doesNotExist(HttpHeaders.SET_COOKIE)
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(studentCode)
                .jsonPath("$.sandboxPreviewToken").isNotEmpty()
                .jsonPath("$.token").doesNotExist()
                .returnResult();

        JsonNode regJson = jsonMapper.readTree(regRes.getResponseBody());
        String previewToken = regJson.get("sandboxPreviewToken").asString();

        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", previewToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);

        EntityExchangeResult<byte[]> loginRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", studentCode, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .returnResult();

        String accessToken = jsonMapper.readTree(loginRes.getResponseBody()).get("token").asString();
        List<String> setCookies = Objects.requireNonNull(
                loginRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "Missing Set-Cookie headers on login"
        );
        String sessionCookiePair = extractCookiePair(setCookies, BearerAuthFilter.SESSION_COOKIE_NAME);
        String refreshCookiePair = extractCookiePair(setCookies, BearerAuthFilter.REFRESH_COOKIE_NAME);
        return new RegisteredStudentSession(accessToken, sessionCookiePair, refreshCookiePair);
    }

    public static String extractCookiePair(List<String> setCookies, String cookieName) {
        assertThat(setCookies).isNotNull();
        String full = setCookies.stream()
                .filter(c -> c.startsWith(cookieName + "="))
                .findFirst()
                .orElseThrow(() -> new AssertionError("Missing Set-Cookie " + cookieName));
        return full.split(";", 2)[0];
    }

    public static void cleanupTestStudents(JdbcTemplate jdbcTemplate, String prefixLike) {
        jdbcTemplate.update("DELETE FROM app_users WHERE student_code LIKE ?", prefixLike);
    }

    public record RegisteredStudentSession(
            String accessToken,
            String sessionCookiePair,
            String refreshCookiePair
    ) {
    }
}
