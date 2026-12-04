package vn.edu.hust.powerlink.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.time.Instant;
import org.springframework.core.env.Environment;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.common.validation.StudentCode;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String PATH_ROOT = "/";
    private static final String PATH_AUTH = "/api/v1/auth";
    private static final String PATH_GOOGLE = "/api/v1/auth/google";
    private static final String SAME_SITE_LAX = "Lax";
    private static final String SAME_SITE_NONE = "None";
    private static final String PROD_PROFILE = "prod";
    private static final String FIELD_REFRESH_TOKEN = "refreshToken";
    private static final String MSG_AUTH_REQUIRED = "Authentication required.";

    private final TokenService tokenService;
    private final AuthService authService;
    private final GoogleOAuthService googleOAuthService;
    private final PowerlinkSecurityProperties securityProperties;
    private final Environment environment;

    public AuthController(
            TokenService tokenService,
            AuthService authService,
            GoogleOAuthService googleOAuthService,
            PowerlinkSecurityProperties securityProperties,
            Environment environment
    ) {
        this.tokenService = tokenService;
        this.authService = authService;
        this.googleOAuthService = googleOAuthService;
        this.securityProperties = securityProperties;
        this.environment = environment;
    }

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest servletRequest
    ) {
        AuthService.AuthSessionResult result = authService.login(request.username(), request.password());
        return respondWithSession(HttpStatus.OK, result, servletRequest);
    }

    @PostMapping("/register")
    public ResponseEntity<LoginResponse> register(
            @Valid @RequestBody RegisterRequest request,
            HttpServletRequest servletRequest
    ) {
        AuthService.AuthSessionResult result = authService.registerStudent(
                request.username(),
                request.studentCode(),
                request.displayName(),
                request.email(),
                request.password()
        );
        return respondWithSession(HttpStatus.CREATED, result, servletRequest);
    }

    @GetMapping("/providers")
    public ResponseEntity<AuthService.AuthProvidersView> providers() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(authService.getProviders());
    }

    @GetMapping("/google/authorize")
    public ResponseEntity<Void> googleAuthorize(HttpServletRequest servletRequest) {
        GoogleOAuthService.AuthorizationRedirect redirect = googleOAuthService.createAuthorizationRedirect();
        ResponseCookie stateCookie = buildCookie(
                GoogleOAuthService.OAUTH_STATE_COOKIE,
                redirect.signedStateCookie(),
                PATH_GOOGLE,
                GoogleOAuthService.OAUTH_STATE_TTL_SECONDS,
                resolveCookieSecure(servletRequest),
                SAME_SITE_LAX
        );
        return ResponseEntity.status(HttpStatus.FOUND)
                .location(URI.create(redirect.authorizationUrl()))
                .header(HttpHeaders.SET_COOKIE, stateCookie.toString())
                .cacheControl(CacheControl.noStore())
                .build();
    }

    @GetMapping("/google/callback")
    public ResponseEntity<Void> googleCallback(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String state,
            @RequestParam(required = false) String error,
            HttpServletRequest servletRequest
    ) {
        boolean secure = resolveCookieSecure(servletRequest);
        String stateCookieValue = BearerAuthFilter.extractCookieValue(
                servletRequest,
                GoogleOAuthService.OAUTH_STATE_COOKIE
        );
        ResponseCookie clearedStateCookie = buildCookie(
                GoogleOAuthService.OAUTH_STATE_COOKIE,
                "",
                PATH_GOOGLE,
                0L,
                secure,
                SAME_SITE_LAX
        );
        try {
            GoogleOAuthService.GoogleIdentity identity = googleOAuthService.verifyAuthorizationCallback(
                    code,
                    state,
                    error,
                    stateCookieValue
            );
            AuthService.AuthSessionResult session = authService.authenticateGoogle(identity);
            ResponseCookie sessionCookie = buildSessionCookie(
                    session.accessToken().token(),
                    tokenService.getAccessTtlSeconds(),
                    secure
            );
            ResponseEntity.BodyBuilder builder = ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create(googleOAuthService.buildSuccessRedirectUrl(
                            session.user().mustSetPassword()
                    )))
                    .header(HttpHeaders.SET_COOKIE, clearedStateCookie.toString())
                    .header(HttpHeaders.SET_COOKIE, sessionCookie.toString())
                    .cacheControl(CacheControl.noStore());
            if (session.refreshToken() != null) {
                ResponseCookie refreshCookie = buildRefreshCookie(
                        session.refreshToken().token(),
                        tokenService.getRefreshTtlSeconds(),
                        secure
                );
                builder.header(HttpHeaders.SET_COOKIE, refreshCookie.toString());
            }
            return builder.build();
        } catch (RuntimeException expected) {
            return ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create(googleOAuthService.buildErrorRedirectUrl("oauth_failed")))
                    .header(HttpHeaders.SET_COOKIE, clearedStateCookie.toString())
                    .cacheControl(CacheControl.noStore())
                    .build();
        }
    }

    @PostMapping("/google")
    public ResponseEntity<LoginResponse> googleLogin(
            @Valid @RequestBody GoogleAuthRequest request,
            HttpServletRequest servletRequest
    ) {
        GoogleOAuthService.GoogleIdentity identity = (request.idToken() != null && !request.idToken().isBlank())
                ? googleOAuthService.verifyIdToken(request.idToken(), null)
                : googleOAuthService.resolveSandboxIdentity(
                        request.sandboxEmail(),
                        request.sandboxName(),
                        request.sandboxSub()
                );
        AuthService.AuthSessionResult result = authService.authenticateGoogle(identity);
        return respondWithSession(HttpStatus.OK, result, servletRequest);
    }

    @PostMapping("/setup-password")
    public ResponseEntity<LoginResponse> setupPassword(
            Authentication authentication,
            @Valid @RequestBody SetupPasswordRequest request,
            HttpServletRequest servletRequest
    ) {
        AuthService.AuthSessionResult result = authService.setupPassword(authentication, request.newPassword());
        return respondWithSession(HttpStatus.OK, result, servletRequest);
    }

    @PostMapping("/refresh")
    public ResponseEntity<LoginResponse> refresh(
            @Valid @RequestBody(required = false) RefreshRequest request,
            HttpServletRequest servletRequest
    ) {
        String cookieRefresh = BearerAuthFilter.extractRefreshToken(servletRequest);
        String bodyRefresh = request != null ? request.refreshToken() : null;
        String rawRefresh = (cookieRefresh != null && !cookieRefresh.isBlank()) ? cookieRefresh : bodyRefresh;
        InputGuards.rejectNullBytes(FIELD_REFRESH_TOKEN, rawRefresh);
        AuthService.AuthSessionResult result = authService.refresh(rawRefresh);
        return respondWithSession(HttpStatus.OK, result, servletRequest);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @Valid @RequestBody(required = false) RefreshRequest request,
            HttpServletRequest servletRequest
    ) {
        String cookieRefresh = BearerAuthFilter.extractRefreshToken(servletRequest);
        String bodyRefresh = request != null ? request.refreshToken() : null;
        String rawRefresh = (cookieRefresh != null && !cookieRefresh.isBlank()) ? cookieRefresh : bodyRefresh;
        authService.logout(BearerAuthFilter.extractAllRawTokens(servletRequest), rawRefresh);

        boolean secure = resolveCookieSecure(servletRequest);
        ResponseCookie clearedSession = buildSessionCookie("", 0L, secure);
        ResponseCookie clearedRefresh = buildRefreshCookie("", 0L, secure);
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, clearedSession.toString())
                .header(HttpHeaders.SET_COOKIE, clearedRefresh.toString())
                .cacheControl(CacheControl.noStore())
                .build();
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        AuthUserView userView = authService.resolveAuthenticatedUser(authentication);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new MeResponse(userView));
    }

    @PostMapping("/student-session")
    public ResponseEntity<StudentSessionResponse> createStudentSession(
            @Valid @RequestBody StudentSessionRequest request
    ) {
        AuthService.StudentSessionResult result = authService.createStudentSession(request.studentCode());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new StudentSessionResponse(
                        result.token(),
                        result.studentCode(),
                        result.expiresAt()
                ));
    }

    @PostMapping("/staff-login")
    public ResponseEntity<StaffLoginResponse> staffLogin(
            @Valid @RequestBody StaffLoginRequest request
    ) {
        AuthService.StaffLoginResult result = authService.staffLogin(request.username(), request.password());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new StaffLoginResponse(
                        result.token(),
                        result.role(),
                        result.counterCode(),
                        result.expiresAt()
                ));
    }

    private ResponseEntity<LoginResponse> respondWithSession(
            HttpStatus status,
            AuthService.AuthSessionResult result,
            HttpServletRequest servletRequest
    ) {
        boolean secure = resolveCookieSecure(servletRequest);
        ResponseCookie sessionCookie = buildSessionCookie(
                result.accessToken().token(),
                tokenService.getAccessTtlSeconds(),
                secure
        );
        ResponseEntity.BodyBuilder builder = ResponseEntity.status(status)
                .header(HttpHeaders.SET_COOKIE, sessionCookie.toString())
                .cacheControl(CacheControl.noStore());
        if (result.refreshToken() != null) {
            ResponseCookie refreshCookie = buildRefreshCookie(
                    result.refreshToken().token(),
                    tokenService.getRefreshTtlSeconds(),
                    secure
            );
            builder.header(HttpHeaders.SET_COOKIE, refreshCookie.toString());
        }
        return builder.body(new LoginResponse(
                result.accessToken().token(),
                result.accessToken().expiresAt(),
                result.user()
        ));
    }

    boolean resolveCookieSecure(HttpServletRequest request) {
        if (environment != null && environment.matchesProfiles(PROD_PROFILE)) {
            return true;
        }
        String sameSite = securityProperties.effectiveCookieSameSite();
        String configured = securityProperties.cookieSecure();
        if (SAME_SITE_NONE.equalsIgnoreCase(sameSite) || "true".equalsIgnoreCase(configured)) {
            return true;
        }
        return !"false".equalsIgnoreCase(configured) && request.isSecure();
    }

    private ResponseCookie buildSessionCookie(String tokenValue, long maxAgeSeconds, boolean secure) {
        return buildCookie(
                BearerAuthFilter.SESSION_COOKIE_NAME,
                tokenValue,
                PATH_ROOT,
                maxAgeSeconds,
                secure,
                securityProperties.effectiveCookieSameSite()
        );
    }

    private ResponseCookie buildRefreshCookie(String tokenValue, long maxAgeSeconds, boolean secure) {
        return buildCookie(
                BearerAuthFilter.REFRESH_COOKIE_NAME,
                tokenValue,
                PATH_AUTH,
                maxAgeSeconds,
                secure,
                securityProperties.effectiveCookieSameSite()
        );
    }

    private static ResponseCookie buildCookie(
            String name,
            String value,
            String path,
            long maxAgeSeconds,
            boolean secure,
            String sameSite
    ) {
        return ResponseCookie.from(name, value)
                .httpOnly(true)
                .secure(secure)
                .sameSite(sameSite)
                .path(path)
                .maxAge(maxAgeSeconds)
                .build();
    }

    public record LoginRequest(
            @NotBlank @Size(max = 254) String username,
            @NotBlank @Size(max = 72) String password
    ) {
    }

    public record RegisterRequest(
            @Size(max = 64) String username,
            @Size(max = 32) String studentCode,
            @NotBlank @Size(min = 2, max = 120) String displayName,
            @Email @Size(max = 160) String email,
            @NotBlank @Size(min = 8, max = 72) String password
    ) {
    }

    public record GoogleAuthRequest(
            @Size(max = 4096) String idToken,
            @Email @Size(max = 160) String sandboxEmail,
            @Size(max = 120) String sandboxName,
            @Size(max = 128) String sandboxSub
    ) {
    }

    public record SetupPasswordRequest(@NotBlank @Size(min = 8, max = 72) String newPassword) {
    }

    public record RefreshRequest(@Size(max = 4096) String refreshToken) {
    }

    public record LoginResponse(String token, Instant expiresAt, AuthUserView user) {
    }

    public record MeResponse(AuthUserView user) {
    }

    public record StudentSessionRequest(@NotBlank @StudentCode String studentCode) {
    }

    public record StudentSessionResponse(String token, String studentCode, Instant expiresAt) {
    }

    public record StaffLoginRequest(
            @NotBlank @Size(max = 64) String username,
            @NotBlank @Size(max = 72) String password
    ) {
    }

    public record StaffLoginResponse(
            String token,
            String role,
            String counterCode,
            Instant expiresAt
    ) {
    }
}
