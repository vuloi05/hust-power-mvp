package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.config.PowerlinkRateLimitProperties;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

class RateLimitFilterTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-01T08:15:00Z"), ZoneOffset.UTC);

    private TokenService tokenService;
    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void setUp() {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkSecurityProperties securityProperties =
                new PowerlinkSecurityProperties("test-secret", 240L, 480L, "");
        tokenService = new TokenService(securityProperties, FIXED_CLOCK, jsonMapper);
        ProblemResponseWriter writer = new ProblemResponseWriter(FIXED_CLOCK, jsonMapper);
        PowerlinkRateLimitProperties rateLimitProperties = new PowerlinkRateLimitProperties(
                true,
                2L,
                2L,
                60L,
                2L,
                2L,
                60L,
                10L,
                10L,
                60L
        );
        rateLimitFilter = new RateLimitFilter(rateLimitProperties, writer, tokenService);
    }

    @Test
    void enforcesPerStudentWriteBucketFromBearerTokenEvenAcrossDifferentIps()
            throws ServletException, IOException {
        String studentToken = issueAccountToken("20225678");

        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/desks/1/check-in");
            req.setRemoteAddr(ipv4(10, 0, 0, attempt));
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
            MockHttpServletResponse res = new MockHttpServletResponse();
            AtomicInteger chainCount = new AtomicInteger();

            rateLimitFilter.doFilter(req, res, new CountingFilterChain(chainCount));

            assertThat(chainCount.get()).isEqualTo(1);
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(res.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(2 - attempt));
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/v1/desks/1/check-in");
        blockedReq.setRemoteAddr(ipv4(10, 0, 0, 99));
        blockedReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        AtomicInteger blockedChainCount = new AtomicInteger();

        rateLimitFilter.doFilter(blockedReq, blockedRes, new CountingFilterChain(blockedChainCount));

        assertThat(blockedChainCount.get()).isZero();
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
        assertThat(blockedRes.getContentAsString()).contains("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void avoidsDoubleConsumingWhenHeaderAndBearerTokenShareSameStudentCode()
            throws ServletException, IOException {
        String studentToken = issueAccountToken("20225678");

        MockHttpServletRequest firstReq = new MockHttpServletRequest("POST", "/api/v1/holds");
        firstReq.setRemoteAddr(ipv4(10, 0, 1, 1));
        firstReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225678");
        firstReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse firstRes = new MockHttpServletResponse();

        rateLimitFilter.doFilter(firstReq, firstRes, new MockFilterChain());

        assertThat(firstRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(firstRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        MockHttpServletRequest secondReq = new MockHttpServletRequest("POST", "/api/v1/holds");
        secondReq.setRemoteAddr(ipv4(10, 0, 1, 2));
        secondReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225678");
        secondReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse secondRes = new MockHttpServletResponse();

        rateLimitFilter.doFilter(secondReq, secondRes, new MockFilterChain());

        assertThat(secondRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(secondRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");
    }

    @Test
    void enforcesRateLimitBeforeBearerAuthWhenBruteForcingInvalidTokens()
            throws ServletException, IOException {
        String staffPath = "/api/v1/staff/probe";
        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", staffPath);
            req.setRemoteAddr(ipv4(10, 0, 2, 10));
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + "invalid.token." + attempt);
            MockHttpServletResponse res = new MockHttpServletResponse();
            AtomicInteger chainCount = new AtomicInteger();

            rateLimitFilter.doFilter(req, res, new CountingFilterChain(chainCount));

            assertThat(chainCount.get()).isEqualTo(1);
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", staffPath);
        blockedReq.setRemoteAddr(ipv4(10, 0, 2, 10));
        blockedReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + "invalid.token.3");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        AtomicInteger blockedChainCount = new AtomicInteger();

        rateLimitFilter.doFilter(blockedReq, blockedRes, new CountingFilterChain(blockedChainCount));

        assertThat(blockedChainCount.get()).isZero();
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
    }

    @Test
    void ignoresMismatchedStudentCodeHeaderWhenValidStudentBearerTokenIsPresent()
            throws ServletException, IOException {
        String token20225678 = issueAccountToken("20225678");

        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/holds");
            req.setRemoteAddr(ipv4(10, 0, 3, attempt));
            req.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20229999");
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token20225678);
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        // Victim 20229999 bucket must remain completely untouched by attacker 20225678.
        String token20229999 = issueAccountToken("20229999");
        MockHttpServletRequest followUpOnVictimStudent = new MockHttpServletRequest("POST", "/api/v1/holds");
        followUpOnVictimStudent.setRemoteAddr(ipv4(10, 0, 3, 50));
        followUpOnVictimStudent.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token20229999);
        followUpOnVictimStudent.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20229999");
        MockHttpServletResponse victimRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(followUpOnVictimStudent, victimRes, new MockFilterChain());
        assertThat(victimRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(victimRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        // Attacker 20225678's own bucket must be exhausted.
        MockHttpServletRequest followUpOnTokenStudent = new MockHttpServletRequest("POST", "/api/v1/holds");
        followUpOnTokenStudent.setRemoteAddr(ipv4(10, 0, 3, 51));
        followUpOnTokenStudent.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token20225678);
        MockHttpServletResponse tokenRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(followUpOnTokenStudent, tokenRes, new MockFilterChain());
        assertThat(tokenRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
    }

    @Test
    void doesNotPoisonStudentBucketWhenInvalidBearerTokenIsSentWithStudentHeader()
            throws ServletException, IOException {
        for (int attempt = 1; attempt <= 3; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/holds");
            req.setRemoteAddr(ipv4(10, 0, 4, attempt));
            req.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20227777");
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + "invalid.forged.token");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        // Victim 20227777 must still have full capacity (2 -> remaining 1).
        String token20227777 = issueAccountToken("20227777");
        MockHttpServletRequest victimReq = new MockHttpServletRequest("POST", "/api/v1/holds");
        victimReq.setRemoteAddr(ipv4(10, 0, 4, 99));
        victimReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token20227777);
        victimReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20227777");
        MockHttpServletResponse victimRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(victimReq, victimRes, new MockFilterChain());
        assertThat(victimRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(victimRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");
    }

    @Test
    void doesNotConsumeStudentWriteBucketWhenUnauthenticatedCallerSendsStudentHeader()
            throws ServletException, IOException {
        for (int attempt = 1; attempt <= 5; attempt++) {
            MockHttpServletRequest anonReq = new MockHttpServletRequest("POST", "/api/v1/student/desks/1/check-in");
            anonReq.setRemoteAddr(ipv4(10, 0, 8, attempt));
            anonReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225678");
            MockHttpServletResponse anonRes = new MockHttpServletResponse();
            rateLimitFilter.doFilter(anonReq, anonRes, new MockFilterChain());
            assertThat(anonRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        // Authenticated 20225678 must still have untouched WRITE capacity (2 -> remaining 1).
        String studentToken = issueAccountToken("20225678");
        MockHttpServletRequest authReq = new MockHttpServletRequest("POST", "/api/v1/student/desks/1/check-in");
        authReq.setRemoteAddr(ipv4(10, 0, 8, 99));
        authReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse authRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(authReq, authRes, new MockFilterChain());
        assertThat(authRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(authRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");
    }

    @Test
    void enforcesStaffWriteBucketAndIgnoresStudentHeaderOnStaffRoutes()
            throws ServletException, IOException {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties staffProperties = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                2L, 2L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                4L, 4L, 60L,
                10L, 10L, 60L
        );
        RateLimitFilter staffFilter = new RateLimitFilter(
                staffProperties,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        String staffToken = tokenService.issueStaffToken("counter_staff", "D9-T1").token();

        for (int attempt = 1; attempt <= 4; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/staff/loans/checkout");
            req.setRemoteAddr(ipv4(10, 0, 5, 1));
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken);
            req.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20228888");
            MockHttpServletResponse res = new MockHttpServletResponse();
            staffFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(res.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(4 - attempt));
        }

        // 5th staff call must hit STAFF_WRITE 429 limit (not bypassed via X-Student-Code).
        MockHttpServletRequest blockedStaffReq = new MockHttpServletRequest("POST", "/api/v1/staff/loans/checkout");
        blockedStaffReq.setRemoteAddr(ipv4(10, 0, 5, 1));
        blockedStaffReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken);
        blockedStaffReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20228888");
        MockHttpServletResponse blockedStaffRes = new MockHttpServletResponse();
        staffFilter.doFilter(blockedStaffReq, blockedStaffRes, new MockFilterChain());
        assertThat(blockedStaffRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());

        // Student 20228888's WRITE bucket must remain untouched (2 -> remaining 1).
        String student20228888Token = issueAccountToken("20228888");
        MockHttpServletRequest studentReq = new MockHttpServletRequest("POST", "/api/v1/holds");
        studentReq.setRemoteAddr(ipv4(10, 0, 5, 2));
        studentReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + student20228888Token);
        studentReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20228888");
        MockHttpServletResponse studentRes = new MockHttpServletResponse();
        staffFilter.doFilter(studentReq, studentRes, new MockFilterChain());
        assertThat(studentRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(studentRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");
    }

    @Test
    void exemptsOnlyActuatorHealthAndNotOtherActuatorSubpaths() {
        MockHttpServletRequest health = new MockHttpServletRequest("GET", "/actuator/health");
        MockHttpServletRequest healthSub = new MockHttpServletRequest("GET", "/actuator/health/readiness");
        MockHttpServletRequest metrics = new MockHttpServletRequest("GET", "/actuator/metrics");
        MockHttpServletRequest apiHealth = new MockHttpServletRequest("GET", "/api/health");

        assertThat(rateLimitFilter.shouldNotFilter(health)).isTrue();
        assertThat(rateLimitFilter.shouldNotFilter(healthSub)).isTrue();
        assertThat(rateLimitFilter.shouldNotFilter(apiHealth)).isTrue();
        assertThat(rateLimitFilter.shouldNotFilter(metrics)).isFalse();
    }

    @Test
    void isolatesBurstingStudentFromOtherStudentsAndStaffBehindSameCampusNatIp()
            throws ServletException, IOException {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties natProperties = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                2L, 2L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                20L, 20L, 60L,
                10L, 10L, 60L
        );
        RateLimitFilter natFilter = new RateLimitFilter(
                natProperties,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        String natIp = ipv4(172, 18, 0, 5);
        String burstStudentToken = issueAccountToken("20225555");
        String cleanStudentToken = issueAccountToken("20226666");

        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest burstReq = new MockHttpServletRequest("POST", "/api/v1/desks/1/check-in");
            burstReq.setRemoteAddr(natIp);
            burstReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + burstStudentToken);
            burstReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225555");
            MockHttpServletResponse burstRes = new MockHttpServletResponse();
            natFilter.doFilter(burstReq, burstRes, new MockFilterChain());
            assertThat(burstRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        for (int attempt = 3; attempt <= 5; attempt++) {
            MockHttpServletRequest burstReq = new MockHttpServletRequest("POST", "/api/v1/desks/1/check-in");
            burstReq.setRemoteAddr(natIp);
            burstReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + burstStudentToken);
            burstReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225555");
            MockHttpServletResponse burstRes = new MockHttpServletResponse();
            natFilter.doFilter(burstReq, burstRes, new MockFilterChain());
            assertThat(burstRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        }

        MockHttpServletRequest cleanStudentReq = new MockHttpServletRequest("POST", "/api/v1/desks/1/check-in");
        cleanStudentReq.setRemoteAddr(natIp);
        cleanStudentReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + cleanStudentToken);
        cleanStudentReq.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20226666");
        MockHttpServletResponse cleanStudentRes = new MockHttpServletResponse();
        natFilter.doFilter(cleanStudentReq, cleanStudentRes, new MockFilterChain());
        assertThat(cleanStudentRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(cleanStudentRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        String staffToken = tokenService.issueStaffToken("counter_staff", "D9-T1").token();
        MockHttpServletRequest staffReq = new MockHttpServletRequest("POST", "/api/v1/staff/loans/checkout");
        staffReq.setRemoteAddr(natIp);
        staffReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken);
        MockHttpServletResponse staffRes = new MockHttpServletResponse();
        natFilter.doFilter(staffReq, staffRes, new MockFilterChain());
        assertThat(staffRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(staffRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("19");
    }

    @Test
    void readsSessionCookieAndHandlesAdminAndAuthMeReadBucket() throws ServletException, IOException {
        String studentToken = issueAccountToken("20235768");
        MockHttpServletRequest cookieReq = new MockHttpServletRequest("POST", "/api/v1/student/holds");
        cookieReq.setRemoteAddr(ipv4(10, 0, 6, 1));
        cookieReq.setCookies(new Cookie(BearerAuthFilter.SESSION_COOKIE_NAME, studentToken));
        MockHttpServletResponse cookieRes = new MockHttpServletResponse();

        rateLimitFilter.doFilter(cookieReq, cookieRes, new MockFilterChain());
        assertThat(cookieRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(cookieRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        String adminToken = tokenService.issueAdminToken("admin_hust", "Hust Power Admin").token();
        MockHttpServletRequest adminReq = new MockHttpServletRequest("PATCH", "/api/v1/admin/buildings/C7");
        adminReq.setRemoteAddr(ipv4(10, 0, 6, 2));
        adminReq.setCookies(new Cookie(BearerAuthFilter.SESSION_COOKIE_NAME, adminToken));
        MockHttpServletResponse adminRes = new MockHttpServletResponse();

        rateLimitFilter.doFilter(adminReq, adminRes, new MockFilterChain());
        assertThat(adminRes.getStatus()).isEqualTo(HttpStatus.OK.value());

        MockHttpServletRequest meReq = new MockHttpServletRequest("GET", "/api/v1/auth/me");
        meReq.setRemoteAddr(ipv4(10, 0, 6, 3));
        MockHttpServletResponse meRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(meReq, meRes, new MockFilterChain());
        assertThat(meRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(meRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("9");

        // GET /api/v1/auth/session also uses READ bucket (cap=10), leaving AUTH bucket (cap=2) untouched.
        MockHttpServletRequest sessionReq = new MockHttpServletRequest("GET", "/api/v1/auth/session");
        sessionReq.setRemoteAddr(ipv4(10, 0, 6, 3));
        MockHttpServletResponse sessionRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(sessionReq, sessionRes, new MockFilterChain());
        assertThat(sessionRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(sessionRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("8");

        MockHttpServletRequest authPostReq = new MockHttpServletRequest("POST", "/api/v1/auth/refresh");
        authPostReq.setRemoteAddr(ipv4(10, 0, 6, 3));
        MockHttpServletResponse authPostRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(authPostReq, authPostRes, new MockFilterChain());
        assertThat(authPostRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(authPostRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        // PATCH /api/v1/auth/me and POST /api/v1/auth/me/avatar MUST hit the AUTH bucket (cap=2), NOT READ.
        String profileIp = ipv4(10, 0, 6, 4);
        MockHttpServletRequest patchMeReq = new MockHttpServletRequest("PATCH", "/api/v1/auth/me");
        patchMeReq.setRemoteAddr(profileIp);
        MockHttpServletResponse patchMeRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(patchMeReq, patchMeRes, new MockFilterChain());
        assertThat(patchMeRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(patchMeRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        MockHttpServletRequest avatarReq = new MockHttpServletRequest("POST", "/api/v1/auth/me/avatar");
        avatarReq.setRemoteAddr(profileIp);
        MockHttpServletResponse avatarRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(avatarReq, avatarRes, new MockFilterChain());
        assertThat(avatarRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(avatarRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");

        MockHttpServletRequest blockedAvatarReq = new MockHttpServletRequest("DELETE", "/api/v1/auth/me/avatar");
        blockedAvatarReq.setRemoteAddr(profileIp);
        MockHttpServletResponse blockedAvatarRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(blockedAvatarReq, blockedAvatarRes, new MockFilterChain());
        assertThat(blockedAvatarRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedAvatarRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
    }

    @Test
    void rateLimitsPostAuthLoginWith429AndRetryAfter() throws ServletException, IOException {
        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest loginReq = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            loginReq.setRemoteAddr(ipv4(10, 0, 7, 1));
            MockHttpServletResponse loginRes = new MockHttpServletResponse();
            rateLimitFilter.doFilter(loginReq, loginRes, new MockFilterChain());
            assertThat(loginRes.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(loginRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(2 - attempt));
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        blockedReq.setRemoteAddr(ipv4(10, 0, 7, 1));
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(blockedReq, blockedRes, new MockFilterChain());
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
        assertThat(blockedRes.getContentAsString()).contains("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void rateLimitsPasswordResetSeparatelyFromGeneralAuthAndReturns429()
            throws ServletException, IOException {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties resetProps = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                10L, 10L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                20L, 20L, 60L,
                10L, 10L, 60L,
                2L, 2L, 60L
        );
        RateLimitFilter resetFilter = new RateLimitFilter(
                resetProps,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        String clientIp = ipv4(10, 0, 9, 1);

        MockHttpServletRequest forgotReq = new MockHttpServletRequest("POST", "/api/v1/auth/forgot-password");
        forgotReq.setRemoteAddr(clientIp);
        MockHttpServletResponse forgotRes = new MockHttpServletResponse();
        resetFilter.doFilter(forgotReq, forgotRes, new MockFilterChain());
        assertThat(forgotRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(forgotRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");

        MockHttpServletRequest resetReq = new MockHttpServletRequest("POST", "/api/v1/auth/reset-password");
        resetReq.setRemoteAddr(clientIp);
        MockHttpServletResponse resetRes = new MockHttpServletResponse();
        resetFilter.doFilter(resetReq, resetRes, new MockFilterChain());
        assertThat(resetRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(resetRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/v1/auth/forgot-password");
        blockedReq.setRemoteAddr(clientIp);
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        resetFilter.doFilter(blockedReq, blockedRes, new MockFilterChain());
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
        assertThat(blockedRes.getContentAsString()).contains("RATE_LIMIT_EXCEEDED");

        // General AUTH bucket from the same IP must remain unaffected.
        MockHttpServletRequest loginReq = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        loginReq.setRemoteAddr(clientIp);
        MockHttpServletResponse loginRes = new MockHttpServletResponse();
        resetFilter.doFilter(loginReq, loginRes, new MockFilterChain());
        assertThat(loginRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(loginRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("9");
    }

    @Test
    void ignoresLegacyStudentSessionTokenWhenResolvingRateLimitContext()
            throws ServletException, IOException {
        String legacyStudentSessionToken = TestJwtHelper.forgeLegacyStudentSessionJwt(
                tokenService, FIXED_CLOCK, JsonMapper.builder().build(), "20225678"
        );
        for (int attempt = 1; attempt <= 3; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/holds");
            req.setRemoteAddr(ipv4(10, 0, 99, attempt));
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + legacyStudentSessionToken);
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
        }

        String realStudentToken = issueAccountToken("20225678");
        MockHttpServletRequest realReq = new MockHttpServletRequest("POST", "/api/v1/holds");
        realReq.setRemoteAddr(ipv4(10, 0, 99, 50));
        realReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + realStudentToken);
        MockHttpServletResponse realRes = new MockHttpServletResponse();
        rateLimitFilter.doFilter(realReq, realRes, new MockFilterChain());
        assertThat(realRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(realRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("1");
    }

    @Test
    void enforcesDedicatedStaffLookupBucketByUsernameAndIpFallbackSeparatelyFromRead()
            throws ServletException, IOException {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties lookupProps = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                100L, 100L, 60L,
                20L, 20L, 60L,
                10L, 10L, 60L,
                5L, 5L, 60L
        );
        RateLimitFilter lookupFilter = new RateLimitFilter(
                lookupProps,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        String staffD9Token = tokenService.issueStaffToken("staff_d9", "D9-T1").token();
        String staffTcToken = tokenService.issueStaffToken("staff_tc", "TC-T1").token();
        String sharedIp = ipv4(10, 0, 20, 1);

        for (int attempt = 1; attempt <= 20; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
            req.setRemoteAddr(ipv4(10, 0, 20, attempt));
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffD9Token);
            MockHttpServletResponse res = new MockHttpServletResponse();
            lookupFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(res.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(20 - attempt));
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
        blockedReq.setRemoteAddr(sharedIp);
        blockedReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffD9Token);
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        AtomicInteger blockedChainCount = new AtomicInteger();
        lookupFilter.doFilter(blockedReq, blockedRes, new CountingFilterChain(blockedChainCount));

        assertThat(blockedChainCount.get()).isZero();
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
        assertThat(blockedRes.getContentAsString()).contains("RATE_LIMIT_EXCEEDED");

        // Another staff user on the same IP still has a full STAFF_LOOKUP bucket.
        MockHttpServletRequest otherStaffReq = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
        otherStaffReq.setRemoteAddr(sharedIp);
        otherStaffReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffTcToken);
        MockHttpServletResponse otherStaffRes = new MockHttpServletResponse();
        lookupFilter.doFilter(otherStaffReq, otherStaffRes, new MockFilterChain());
        assertThat(otherStaffRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(otherStaffRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("19");

        // Generic READ endpoints remain on the READ bucket (100 -> remaining 99).
        MockHttpServletRequest readReq = new MockHttpServletRequest("GET", "/api/v1/counters");
        readReq.setRemoteAddr(sharedIp);
        readReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffD9Token);
        MockHttpServletResponse readRes = new MockHttpServletResponse();
        lookupFilter.doFilter(readReq, readRes, new MockFilterChain());
        assertThat(readRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(readRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("99");

        // Anonymous or non-privileged callers fall back to STAFF_LOOKUP:ip:<clientIp>.
        String fallbackIp = ipv4(10, 0, 21, 9);
        for (int attempt = 1; attempt <= 20; attempt++) {
            MockHttpServletRequest anonReq = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
            anonReq.setRemoteAddr(fallbackIp);
            MockHttpServletResponse anonRes = new MockHttpServletResponse();
            lookupFilter.doFilter(anonReq, anonRes, new MockFilterChain());
            assertThat(anonRes.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(anonRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(20 - attempt));
        }
        MockHttpServletRequest blockedAnonReq = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
        blockedAnonReq.setRemoteAddr(fallbackIp);
        MockHttpServletResponse blockedAnonRes = new MockHttpServletResponse();
        lookupFilter.doFilter(blockedAnonReq, blockedAnonRes, new MockFilterChain());
        assertThat(blockedAnonRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedAnonRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");
        assertThat(blockedAnonRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
    }

    @Test
    void enforcesConfiguredStaffLookupPropertiesAndStudentTokenIpFallback()
            throws ServletException, IOException {
        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties customProps = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                100L, 100L, 60L,
                20L, 20L, 60L,
                10L, 10L, 60L,
                5L, 5L, 60L,
                3L, 3L, 60L
        );
        RateLimitFilter customFilter = new RateLimitFilter(
                customProps,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        String studentToken = issueAccountToken("20225678");
        String clientIp = ipv4(10, 0, 22, 5);

        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
            req.setRemoteAddr(clientIp);
            req.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
            MockHttpServletResponse res = new MockHttpServletResponse();
            customFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(res.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(3 - attempt));
        }

        MockHttpServletRequest headReq = new MockHttpServletRequest("HEAD", "/api/v1/staff/loans/lookup");
        headReq.setRemoteAddr(clientIp);
        headReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse headRes = new MockHttpServletResponse();
        customFilter.doFilter(headReq, headRes, new MockFilterChain());
        assertThat(headRes.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(headRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("GET", "/api/v1/staff/loans/lookup");
        blockedReq.setRemoteAddr(clientIp);
        blockedReq.addHeader(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + studentToken);
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        customFilter.doFilter(blockedReq, blockedRes, new MockFilterChain());
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING)).isEqualTo("0");
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
    }

    @Test
    void exemptsRoomVisionSseAndEnforcesDedicatedVisionInternalBucket() throws ServletException, IOException {
        MockHttpServletRequest roomSse = new MockHttpServletRequest("GET", "/api/v1/rooms/D4-201/events");
        assertThat(rateLimitFilter.shouldNotFilter(roomSse)).isTrue();

        JsonMapper jsonMapper = JsonMapper.builder().build();
        PowerlinkRateLimitProperties visionProps = new PowerlinkRateLimitProperties(
                true,
                10L, 10L, 60L,
                10L, 10L, 60L,
                10L, 10L, 60L,
                100L, 100L, 60L,
                20L, 20L, 60L,
                10L, 10L, 60L,
                5L, 5L, 60L,
                5L, 5L, 60L,
                5L, 5L, 60L,
                5L, 5L, 60L,
                2L, 2L, 60L
        );
        RateLimitFilter visionFilter = new RateLimitFilter(
                visionProps,
                new ProblemResponseWriter(FIXED_CLOCK, jsonMapper),
                tokenService
        );
        for (int attempt = 1; attempt <= 2; attempt++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/vision/events");
            req.addHeader("X-Vision-Camera-Code", "CAM-D4-201");
            req.setRemoteAddr(ipv4(10, 0, 30, 1));
            MockHttpServletResponse res = new MockHttpServletResponse();
            visionFilter.doFilter(req, res, new MockFilterChain());
            assertThat(res.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(res.getHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING))
                    .isEqualTo(Integer.toString(2 - attempt));
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/internal/v1/vision/events");
        blockedReq.addHeader("X-Vision-Camera-Code", "CAM-D4-201");
        blockedReq.setRemoteAddr(ipv4(10, 0, 30, 1));
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        visionFilter.doFilter(blockedReq, blockedRes, new MockFilterChain());
        assertThat(blockedRes.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS.value());
        assertThat(blockedRes.getHeader(HttpHeaders.RETRY_AFTER)).isNotBlank();
    }

    private String issueAccountToken(String studentCode) {
        return tokenService.issueAccessToken(new AccountStub(studentCode)).token();
    }

    private static String ipv4(int o1, int o2, int o3, int o4) {
        return o1 + "." + o2 + "." + o3 + "." + o4;
    }

    private record AccountStub(String studentCode) implements AppUserAccountView {
        @Override
        public Long getId() {
            return 100L;
        }

        @Override
        public String getUsername() {
            return studentCode;
        }

        @Override
        public String getPasswordHash() {
            return "$2a$10$hash";
        }

        @Override
        public String getRole() {
            return TokenService.ROLE_STUDENT;
        }

        @Override
        public String getDisplayName() {
            return "Student " + studentCode;
        }

        @Override
        public String getStudentCode() {
            return studentCode;
        }

        @Override
        public String getEmail() {
            return studentCode + "@sis.hust.edu.vn";
        }

        @Override
        public boolean isEmailVerified() {
            return true;
        }

        @Override
        public String getAuthProvider() {
            return AppUserEntity.PROVIDER_LOCAL;
        }

        @Override
        public boolean isMustSetPassword() {
            return false;
        }

        @Override
        public long getTokenVersion() {
            return 1L;
        }

        @Override
        public Long getAssignedCounterId() {
            return null;
        }

        @Override
        public String getCounterCode() {
            return null;
        }

        @Override
        public String getAvatarUrl() {
            return null;
        }

        @Override
        public boolean isEnabled() {
            return true;
        }
    }

    private static final class CountingFilterChain extends MockFilterChain {

        private final AtomicInteger counter;

        private CountingFilterChain(AtomicInteger counter) {
            this.counter = counter;
        }

        @Override
        public void doFilter(ServletRequest request, ServletResponse response) {
            counter.incrementAndGet();
        }
    }
}
