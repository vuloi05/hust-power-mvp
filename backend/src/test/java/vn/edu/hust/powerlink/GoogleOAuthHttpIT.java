package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doReturn;

import java.net.URI;
import java.util.List;
import java.util.Objects;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.util.UriComponentsBuilder;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.GoogleOAuthService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.security.google-mode=oauth2",
    "powerlink.security.google-client-id=test-client.apps.googleusercontent.com",
    "powerlink.security.google-client-secret=test-secret"
})
class GoogleOAuthHttpIT {

    private static final String TEST_GOOGLE_EMAIL = "oauth.http.it@sis.hust.edu.vn";

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @MockitoSpyBean
    private GoogleOAuthService googleOAuthService;

    @AfterEach
    void cleanupOAuthTestUser() {
        jdbcTemplate.update(
                "DELETE FROM user_refresh_tokens WHERE user_id IN "
                        + "(SELECT id FROM app_users WHERE email = ?)",
                TEST_GOOGLE_EMAIL
        );
        jdbcTemplate.update("DELETE FROM app_users WHERE email = ?", TEST_GOOGLE_EMAIL);
    }

    @Test
    void googleAuthorizeAndCallbackEndpointsHandleErrorsAndHappyPathCookies() {
        restTestClient.get().uri("/api/v1/auth/providers")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.googleEnabled").isEqualTo(true)
                .jsonPath("$.googleMode").isEqualTo("oauth2");

        EntityExchangeResult<byte[]> authorizeRes = restTestClient.get().uri("/api/v1/auth/google/authorize")
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.FOUND)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .returnResult();

        URI authLocation = Objects.requireNonNull(
                authorizeRes.getResponseHeaders().getLocation(),
                "Missing authorize Location header");
        assertThat(authLocation.toString()).startsWith("https://accounts.google.com/o/oauth2/v2/auth");
        String stateParam = UriComponentsBuilder.fromUri(authLocation).build().getQueryParams().getFirst("state");
        assertThat(stateParam).isNotBlank();

        List<String> authCookies = authorizeRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE);
        String stateCookiePair = extractCookiePair(authCookies, GoogleOAuthService.OAUTH_STATE_COOKIE);
        String stateCookieValue = stateCookiePair.substring((GoogleOAuthService.OAUTH_STATE_COOKIE + "=").length());

        // Error param -> 302 error redirect + cleared state cookie
        EntityExchangeResult<byte[]> errorRes = restTestClient.get()
                .uri("/api/v1/auth/google/callback?error=access_denied")
                .header(HttpHeaders.COOKIE, stateCookiePair)
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.FOUND)
                .expectBody()
                .returnResult();
        URI errorLocation = Objects.requireNonNull(
                errorRes.getResponseHeaders().getLocation(),
                "Missing error Location header");
        assertThat(errorLocation.toString()).contains("reason=oauth_failed");
        assertThat(errorRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE))
                .anySatisfy(c -> assertThat(c)
                        .startsWith(GoogleOAuthService.OAUTH_STATE_COOKIE + "=")
                        .contains("Max-Age=0"));

        // Tampered state -> 302 error redirect
        EntityExchangeResult<byte[]> mismatchRes = restTestClient.get()
                .uri("/api/v1/auth/google/callback?code=abc&state=tampered")
                .header(HttpHeaders.COOKIE, stateCookiePair)
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.FOUND)
                .expectBody()
                .returnResult();
        URI mismatchLocation = Objects.requireNonNull(
                mismatchRes.getResponseHeaders().getLocation(),
                "Missing mismatch Location header");
        assertThat(mismatchLocation.toString()).contains("reason=oauth_failed");

        // Verified callback -> 302 redirect with HUST_POWER_SESSION + HUST_POWER_REFRESH cookies
        doReturn(new GoogleOAuthService.GoogleIdentity(
                "google-http-it-sub",
                TEST_GOOGLE_EMAIL,
                "OAuth HTTP IT Student",
                null
        )).when(googleOAuthService).verifyAuthorizationCallback("valid-auth-code", stateParam, null, stateCookieValue);

        EntityExchangeResult<byte[]> callbackRes = restTestClient.get()
                .uri("/api/v1/auth/google/callback?code=valid-auth-code&state=" + stateParam)
                .header(HttpHeaders.COOKIE, stateCookiePair)
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.FOUND)
                .expectBody()
                .returnResult();

        URI callbackLocation = Objects.requireNonNull(
                callbackRes.getResponseHeaders().getLocation(),
                "Missing callback Location header");
        assertThat(callbackLocation.toString()).contains("mustSetPassword=true");

        List<String> callbackCookies = callbackRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE);
        String sessionCookiePair = extractCookiePair(callbackCookies, BearerAuthFilter.SESSION_COOKIE_NAME);
        String refreshCookiePair = extractCookiePair(callbackCookies, BearerAuthFilter.REFRESH_COOKIE_NAME);
        assertThat(refreshCookiePair).isNotBlank();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.COOKIE, sessionCookiePair)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.email").isEqualTo(TEST_GOOGLE_EMAIL)
                .jsonPath("$.user.authProvider").isEqualTo("GOOGLE")
                .jsonPath("$.user.mustSetPassword").isEqualTo(true);
    }

    private static String extractCookiePair(List<String> setCookies, String cookieName) {
        assertThat(setCookies).isNotNull();
        if (setCookies == null) {
            throw new AssertionError("Missing Set-Cookie headers");
        }
        String full = setCookies.stream()
                .filter(c -> c.startsWith(cookieName + "="))
                .findFirst()
                .orElseThrow(() -> new AssertionError("Missing Set-Cookie " + cookieName));
        return full.split(";", 2)[0];
    }
}
