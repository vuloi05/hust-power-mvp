package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.security.AppUserAccountView;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.RateLimitFilter;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=true",
    "powerlink.rate-limit.auth-capacity=2",
    "powerlink.rate-limit.auth-refill-tokens=2",
    "powerlink.rate-limit.auth-refill-seconds=60",
    "powerlink.rate-limit.password-reset-capacity=2",
    "powerlink.rate-limit.password-reset-refill-tokens=2",
    "powerlink.rate-limit.password-reset-refill-seconds=60",
    "powerlink.rate-limit.change-password-capacity=2",
    "powerlink.rate-limit.change-password-refill-tokens=2",
    "powerlink.rate-limit.change-password-refill-seconds=60",
    "powerlink.rate-limit.write-capacity=2",
    "powerlink.rate-limit.write-refill-tokens=2",
    "powerlink.rate-limit.write-refill-seconds=60",
    "powerlink.rate-limit.staff-login-capacity=2",
    "powerlink.rate-limit.staff-login-refill-tokens=2",
    "powerlink.rate-limit.staff-login-refill-seconds=60",
    "powerlink.rate-limit.staff-write-capacity=2",
    "powerlink.rate-limit.staff-write-refill-tokens=2",
    "powerlink.rate-limit.staff-write-refill-seconds=60",
    "powerlink.time.fixed-instant=2026-12-03T03:00:00Z"
})
@Import({PostgresTestcontainersConfig.class, RateLimitIT.WriteProbeControllerConfig.class})
class RateLimitIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @AfterEach
    void cleanUpRateLimitStudents() {
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "202298%");
    }

    @Test
    void returns429AndRejectsXForwardedForSpoofingWhenBucketExhausted() {
        restTestClient.post().uri("/api/v1/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("refreshToken", "invalid-refresh-1"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "1");

        restTestClient.post().uri("/api/v1/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("refreshToken", "invalid-refresh-2"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0");

        restTestClient.post().uri("/api/v1/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("refreshToken", "invalid-refresh-3"))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");

        restTestClient.post().uri("/api/v1/auth/refresh")
                .header("X-Forwarded-For", ipv4(198, 51, 100, 77))
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("refreshToken", "invalid-refresh-4"))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");

        restTestClient.get().uri("/api/health")
                .exchange()
                .expectStatus().isOk();

        restTestClient.get().uri("/actuator/health")
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void enforcesWriteRateLimitForStudentBearerTokenWithoutStudentCodeHeader() {
        AppUserAccountView studentAccount = appUserRepository.findAccountByUsername("20225678").orElseThrow();
        String studentToken = tokenService.issueAccessToken(studentAccount).token();

        restTestClient.post().uri("/api/v1/desks/1/probe-write")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "1")
                .expectBody(String.class).isEqualTo("write-ok-1");

        restTestClient.post().uri("/api/v1/desks/1/probe-write")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectBody(String.class).isEqualTo("write-ok-1");

        restTestClient.post().uri("/api/v1/desks/1/probe-write")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                .header("X-Forwarded-For", ipv4(203, 0, 113, 11))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void anonymousStudentHeaderBurstDoesNotExhaustAuthenticatedStudentWriteBucket() {
        String targetStudent = "20229805";
        for (int attempt = 0; attempt < 4; attempt++) {
            restTestClient.post().uri("/api/v1/student/desks/999999/check-in")
                    .header(StudentIdentityResolver.STUDENT_CODE_HEADER, targetStudent)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("portCount", 1))
                    .exchange()
                    .expectStatus().isUnauthorized();
        }

        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, targetStudent
        );
        restTestClient.post().uri("/api/v1/student/desks/999999/check-in")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                .header(StudentIdentityResolver.STUDENT_CODE_HEADER, targetStudent)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("portCount", 1))
                .exchange()
                .expectStatus().isNotFound()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "1");
    }

    @Test
    void enforcesPasswordResetRateLimitWith429AndRetryAfter() {
        restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "nonexistent@sis.hust.edu.vn"))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "1");

        restTestClient.post().uri("/api/v1/auth/reset-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "identifier", "nonexistent@sis.hust.edu.vn",
                        "code", "ABCD2345",
                        "newPassword", "StrongPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0");

        restTestClient.post().uri("/api/v1/auth/forgot-password")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "nonexistent@sis.hust.edu.vn"))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void enforcesStaffLoginAndStaffWriteRateLimitsWith429AndRetryAfter() {
        restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff_d9", "password", "WrongPass#1"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "1");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20225678", "password", "WrongPass#2"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0");

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "20225678", "password", "WrongPass#3"))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");

        Long d9CounterId = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = 'D9-T1'", Long.class
        );
        long staffTokenVersion = appUserRepository.findAccountByUsername("staff_d9")
                .map(account -> account.getTokenVersion())
                .orElse(1L);
        String staffToken = tokenService.issueStaffToken("staff_d9", "D9-T1", staffTokenVersion).token();
        for (int attempt = 1; attempt >= 0; attempt--) {
            restTestClient.post().uri("/api/v1/staff/counters/" + d9CounterId + "/restock")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("addedBatteries", 0, "addedExtensionCords", 0))
                    .exchange()
                    .expectStatus().isOk()
                    .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, String.valueOf(attempt));
        }

        restTestClient.post().uri("/api/v1/staff/counters/" + d9CounterId + "/restock")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("addedBatteries", 1, "addedExtensionCords", 0))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void enforcesStaffLoanLookupRateLimitWith429AndRetryAfter() {
        long d9TokenVersion = appUserRepository.findAccountByUsername("staff_d9")
                .map(account -> account.getTokenVersion())
                .orElse(1L);
        String d9StaffToken = tokenService.issueStaffToken("staff_d9", "D9-T1", d9TokenVersion).token();

        long tcTokenVersion = appUserRepository.findAccountByUsername("staff_tc")
                .map(account -> account.getTokenVersion())
                .orElse(1L);
        String tcStaffToken = tokenService.issueStaffToken("staff_tc", "TC-T1", tcTokenVersion).token();

        for (int attempt = 19; attempt >= 0; attempt--) {
            restTestClient.get()
                    .uri("/api/v1/staff/loans/lookup?studentCode=20225678")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + d9StaffToken)
                    .exchange()
                    .expectStatus().isOk()
                    .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, String.valueOf(attempt));
        }

        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=20225678")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + d9StaffToken)
                .header("X-Forwarded-For", ipv4(198, 51, 100, 99))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0")
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");

        // Another staff user and public READ routes remain unaffected.
        restTestClient.get()
                .uri("/api/v1/staff/loans/lookup?studentCode=20225678")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + tcStaffToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "19");

        restTestClient.get()
                .uri("/api/v1/counters")
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void enforcesChangePasswordRateLimitWith429AndRetryAfter() {
        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20235768"
        );
        for (int attempt = 1; attempt <= 2; attempt++) {
            restTestClient.post().uri("/api/v1/auth/change-password")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("currentPassword", "WrongPass#1", "newPassword", "StrongNewPass@2026"))
                    .exchange()
                    .expectStatus().isUnauthorized();
        }
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", "WrongPass#1", "newPassword", "StrongNewPass@2026"))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");
    }

    private static String ipv4(int o1, int o2, int o3, int o4) {
        return o1 + "." + o2 + "." + o3 + "." + o4;
    }

    @TestConfiguration(proxyBeanMethods = false)
    @RestController
    static class WriteProbeControllerConfig {

        @PostMapping("/api/v1/desks/{deskId}/probe-write")
        String writeProbe(@PathVariable long deskId) {
            return "write-ok-" + deskId;
        }
    }
}
