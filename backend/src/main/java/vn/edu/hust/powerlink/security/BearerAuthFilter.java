package vn.edu.hust.powerlink.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.vision.VisionPaths;

public class BearerAuthFilter extends OncePerRequestFilter {

    public static final String BEARER_PREFIX = "Bearer ";
    public static final String SESSION_COOKIE_NAME = "HUST_POWER_SESSION";
    public static final String REFRESH_COOKIE_NAME = "HUST_POWER_REFRESH";

    private static final String AUTH_ME_PATH = "/api/v1/auth/me";
    private static final String AUTH_SETUP_PASSWORD_PATH = "/api/v1/auth/setup-password";
    private static final String AUTH_CHANGE_PASSWORD_PATH = "/api/v1/auth/change-password";
    private static final String STAFF_PREFIX = "/api/v1/staff";
    private static final String ADMIN_PREFIX = "/api/v1/admin";
    private static final String ME_PREFIX = "/api/v1/me";
    private static final String STUDENT_PREFIX = "/api/v1/student";
    private static final String DESKS_PREFIX = "/api/v1/desks";
    private static final String STUDENT_DESKS_PREFIX = "/api/v1/student/desks";
    private static final String HOLDS_PREFIX = "/api/v1/holds";
    private static final String STUDENT_HOLDS_PREFIX = "/api/v1/student/holds";
    private static final String LOANS_PREFIX = "/api/v1/loans";
    private static final String STUDENT_LOANS_PREFIX = "/api/v1/student/loans";
    private static final String STUDENTS_PREFIX = "/api/v1/students";

    private final TokenService tokenService;
    private final AppUserRepository appUserRepository;
    private final StaffUserRepository staffUserRepository;
    private final ProblemResponseWriter problemResponseWriter;

    public BearerAuthFilter(
            TokenService tokenService,
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            ProblemResponseWriter problemResponseWriter
    ) {
        this.tokenService = tokenService;
        this.appUserRepository = appUserRepository;
        this.staffUserRepository = staffUserRepository;
        this.problemResponseWriter = problemResponseWriter;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return VisionPaths.isInternalVisionPath(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String rawToken = extractRawToken(request);
        if (rawToken == null) {
            filterChain.doFilter(request, response);
            return;
        }

        Optional<TokenService.VerifiedToken> verified = tokenService.verify(rawToken);
        if (verified.isEmpty()) {
            rejectOrContinuePublic(request, response, filterChain);
            return;
        }

        TokenService.VerifiedToken token = verified.get();
        if (TokenService.AUTH_METHOD_STUDENT_SESSION.equals(token.authMethod())) {
            rejectOrContinuePublic(request, response, filterChain);
            return;
        }

        // Direct DB verification preserves zero-stale-auth-window revocation across deletes, disables, and logouts.
        Optional<AppUserAccountView> appUser = appUserRepository.findAccountByUsername(token.subject());
        if (appUser.isPresent()) {
            if (!isTokenConsistentWithAccount(token, appUser.get())) {
                rejectOrContinuePublic(request, response, filterChain);
                return;
            }
        } else if (!isAllowedWithoutAppUserRow(token)) {
            rejectOrContinuePublic(request, response, filterChain);
            return;
        }

        boolean mustSetPassword = appUser.map(account -> account.isMustSetPassword())
                .orElse(token.mustSetPassword());
        if (mustSetPassword && isBlockedPendingPasswordSetup(request)) {
            SecurityContextHolder.clearContext();
            SecurityHeaders.applyMissing(response);
            problemResponseWriter.writeProblemResponse(
                    response,
                    request,
                    HttpStatus.FORBIDDEN,
                    "FORBIDDEN_STUDENT_SCOPE",
                    "forbidden-student-scope"
            );
            return;
        }

        Object principal = resolvePrincipal(token);
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(
                        principal,
                        null,
                        List.of(new SimpleGrantedAuthority(token.role()))
                );
        SecurityContextHolder.getContext().setAuthentication(authentication);
        filterChain.doFilter(request, response);
    }

    public static String extractRawToken(HttpServletRequest request) {
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authHeader != null && authHeader.startsWith(BEARER_PREFIX)) {
            return authHeader.substring(BEARER_PREFIX.length()).trim();
        }
        return extractCookieValue(request, SESSION_COOKIE_NAME);
    }

    public static String extractRefreshToken(HttpServletRequest request) {
        return extractCookieValue(request, REFRESH_COOKIE_NAME);
    }

    public static String extractCookieValue(HttpServletRequest request, String cookieName) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (cookieName.equals(cookie.getName())) {
                    String value = cookie.getValue();
                    if (value != null && !value.isBlank()) {
                        return value.trim();
                    }
                }
            }
        }
        return null;
    }

    public static List<String> extractAllRawTokens(HttpServletRequest request) {
        List<String> tokens = new ArrayList<>();
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authHeader != null && authHeader.startsWith(BEARER_PREFIX)) {
            String bearer = authHeader.substring(BEARER_PREFIX.length()).trim();
            if (!bearer.isEmpty()) {
                tokens.add(bearer);
            }
        }
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (SESSION_COOKIE_NAME.equals(cookie.getName())) {
                    String value = cookie.getValue();
                    if (value != null && !value.isBlank()) {
                        tokens.add(value.trim());
                    }
                }
            }
        }
        return tokens;
    }

    private boolean isAllowedWithoutAppUserRow(TokenService.VerifiedToken token) {
        return TokenService.ROLE_STAFF.equals(token.role())
                && staffUserRepository.findAccountByUsername(token.subject())
                        .filter(staff -> staff.isActive()
                                && Objects.equals(staff.getCounterCode(), token.counterCode()))
                        .isPresent();
    }

    private static boolean isTokenConsistentWithAccount(
            TokenService.VerifiedToken token,
            AppUserAccountView account
    ) {
        if (!account.isEnabled()
                || !Objects.equals(account.getRole(), token.role())
                || token.tokenVersion() != account.getTokenVersion()) {
            return false;
        }
        if (TokenService.ROLE_STAFF.equals(token.role())
                && !Objects.equals(account.getCounterCode(), token.counterCode())) {
            return false;
        }
        return !(TokenService.ROLE_STUDENT.equals(token.role())
                && token.studentCode() != null
                && !Objects.equals(account.getStudentCode(), token.studentCode()));
    }

    private Object resolvePrincipal(TokenService.VerifiedToken token) {
        if (TokenService.ROLE_ADMIN.equals(token.role())) {
            return new AdminPrincipal(token.subject(), token.role(), token.displayName());
        }
        if (TokenService.ROLE_STAFF.equals(token.role())) {
            return new StaffPrincipal(token.subject(), token.role(), token.counterCode());
        }
        String studentCode = (token.studentCode() != null && !token.studentCode().isBlank())
                ? token.studentCode()
                : token.subject();
        return new StudentPrincipal(studentCode);
    }

    private static boolean isBlockedPendingPasswordSetup(HttpServletRequest request) {
        String method = request.getMethod();
        if ("GET".equalsIgnoreCase(method)
                || "HEAD".equalsIgnoreCase(method)
                || "OPTIONS".equalsIgnoreCase(method)) {
            return false;
        }
        String uri = request.getRequestURI();
        return matchesPathPrefix(uri, DESKS_PREFIX)
                || matchesPathPrefix(uri, STUDENT_DESKS_PREFIX)
                || matchesPathPrefix(uri, HOLDS_PREFIX)
                || matchesPathPrefix(uri, STUDENT_HOLDS_PREFIX)
                || matchesPathPrefix(uri, LOANS_PREFIX)
                || matchesPathPrefix(uri, STUDENT_LOANS_PREFIX);
    }

    private static boolean matchesPathPrefix(String uri, String prefix) {
        return uri != null && (uri.equals(prefix) || uri.startsWith(prefix + "/"));
    }

    private void rejectOrContinuePublic(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        SecurityContextHolder.clearContext();
        if (requiresValidTokenWhenPresent(request.getRequestURI())) {
            problemResponseWriter.writeProblemResponse(
                    response,
                    request,
                    HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED_STAFF",
                    "unauthorized-staff"
            );
            return;
        }
        // Ignore stale or invalid session cookies on public endpoints so /login and public GETs remain reachable.
        filterChain.doFilter(request, response);
    }

    private boolean requiresValidTokenWhenPresent(String requestUri) {
        return requestUri != null && (matchesPathPrefix(requestUri, AUTH_ME_PATH)
                || AUTH_SETUP_PASSWORD_PATH.equals(requestUri)
                || AUTH_CHANGE_PASSWORD_PATH.equals(requestUri)
                || requestUri.startsWith(STAFF_PREFIX)
                || requestUri.startsWith(ADMIN_PREFIX)
                || matchesPathPrefix(requestUri, ME_PREFIX)
                || requestUri.startsWith(STUDENT_PREFIX)
                || requestUri.startsWith(DESKS_PREFIX)
                || requestUri.startsWith(HOLDS_PREFIX)
                || requestUri.startsWith(LOANS_PREFIX)
                || requestUri.startsWith(STUDENTS_PREFIX)
                || VisionPaths.isRoomVisionPublicPath(requestUri));
    }
}
