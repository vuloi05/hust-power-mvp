package vn.edu.hust.powerlink.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import org.springframework.core.env.Environment;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.common.validation.HustStudentCode;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String PATH_ROOT = "/";
    private static final String PATH_AUTH = "/api/v1/auth";
    private static final String SAME_SITE_NONE = "None";
    private static final String PROD_PROFILE = "prod";
    private static final String FIELD_REFRESH_TOKEN = "refreshToken";
    private static final String MSG_AUTH_REQUIRED = "Authentication required.";

    private final TokenService tokenService;
    private final AuthService authService;
    private final AuthAvatarService authAvatarService;
    private final EmailVerificationService emailVerificationService;
    private final PowerlinkSecurityProperties securityProperties;
    private final Environment environment;
    private final ProblemResponseWriter problemResponseWriter;
    private final RefreshTokenService refreshTokenService;

    public AuthController(
            TokenService tokenService,
            AuthService authService,
            AuthAvatarService authAvatarService,
            EmailVerificationService emailVerificationService,
            PowerlinkSecurityProperties securityProperties,
            Environment environment,
            ProblemResponseWriter problemResponseWriter,
            RefreshTokenService refreshTokenService
    ) {
        this.tokenService = tokenService;
        this.authService = authService;
        this.authAvatarService = authAvatarService;
        this.emailVerificationService = emailVerificationService;
        this.securityProperties = securityProperties;
        this.environment = environment;
        this.problemResponseWriter = problemResponseWriter;
        this.refreshTokenService = refreshTokenService;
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
    public ResponseEntity<RegisterResponse> register(
            @Valid @RequestBody RegisterRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        EmailVerificationService.RegisterPendingResult result = emailVerificationService.registerStudent(
                request.username(),
                request.studentCode(),
                request.displayName(),
                request.email(),
                request.password(),
                language
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(new RegisterResponse(
                        result.pendingVerification(),
                        result.studentCode(),
                        result.emailMasked(),
                        result.deliveryMode(),
                        result.sandboxPreviewToken(),
                        result.expiresInHours(),
                        result.message()
                ));
    }

    @PostMapping("/verify-email")
    public ResponseEntity<VerifyEmailResponse> verifyEmail(
            @Valid @RequestBody VerifyEmailRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        EmailVerificationService.VerifyEmailResult result =
                emailVerificationService.verifyEmail(request.token(), language);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new VerifyEmailResponse(result.verified(), result.message()));
    }

    @PostMapping("/resend-verification")
    public ResponseEntity<ResendVerificationResponse> resendVerification(
            @Valid @RequestBody ResendVerificationRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        EmailVerificationService.ResendVerificationResult result =
                emailVerificationService.resendVerification(request.identifier(), language);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new ResendVerificationResponse(
                        result.accepted(),
                        result.expiresInHours(),
                        result.deliveryMode(),
                        result.sandboxPreviewToken(),
                        result.message()
                ));
    }

    @GetMapping("/providers")
    public ResponseEntity<AuthService.AuthProvidersView> providers() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(authService.getProviders());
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

    @GetMapping("/session")
    public ResponseEntity<SessionProbeResponse> session(
            Authentication authentication,
            HttpServletRequest servletRequest
    ) {
        AuthUserView authenticatedUser = resolveSessionUser(authentication);
        if (authenticatedUser != null) {
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.noStore())
                    .body(new SessionProbeResponse(true, true, authenticatedUser));
        }
        String rawRefreshToken = BearerAuthFilter.extractRefreshToken(servletRequest);
        boolean canRefresh = refreshTokenService.hasUsableRefreshToken(rawRefreshToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new SessionProbeResponse(false, canRefresh, null));
    }

    private AuthUserView resolveSessionUser(Authentication authentication) {
        if (authentication == null
                || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        try {
            return authService.resolveAuthenticatedUser(authentication);
        } catch (InvalidCredentialsException expected) {
            return null;
        }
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

    @PatchMapping("/me")
    public ResponseEntity<MeResponse> updateProfile(
            Authentication authentication,
            @Valid @RequestBody UpdateProfileRequest request
    ) {
        AuthUserView updated = authService.updateProfile(authentication, request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new MeResponse(updated));
    }

    @PostMapping(value = "/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<MeResponse> uploadAvatar(
            Authentication authentication,
            @RequestParam("file") MultipartFile file
    ) {
        AuthUserView updated = authAvatarService.uploadAvatar(authentication, file);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new MeResponse(updated));
    }

    @DeleteMapping("/me/avatar")
    public ResponseEntity<MeResponse> deleteAvatar(Authentication authentication) {
        AuthUserView updated = authAvatarService.deleteAvatar(authentication);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new MeResponse(updated));
    }

    @PostMapping("/change-password")
    public ResponseEntity<LoginResponse> changePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        AuthService.AuthSessionResult result = authService.changePassword(
                authentication,
                request.currentPassword(),
                request.newPassword(),
                language
        );
        return respondWithSession(HttpStatus.OK, result, servletRequest);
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
        if (environment.matchesProfiles(PROD_PROFILE)) {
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
            @HustStudentCode @Size(max = 32) String studentCode,
            @NotBlank @Size(min = 2, max = 120) String displayName,
            @NotBlank @Email @Size(max = 160) String email,
            @NotBlank @Size(min = 8, max = 72) String password
    ) {
    }

    public record RegisterResponse(
            boolean pendingVerification,
            String studentCode,
            String emailMasked,
            String deliveryMode,
            String sandboxPreviewToken,
            int expiresInHours,
            String message
    ) {
    }

    public record VerifyEmailRequest(@NotBlank @Size(max = 256) String token) {
    }

    public record VerifyEmailResponse(boolean verified, String message) {
    }

    public record ResendVerificationRequest(@NotBlank @Size(max = 254) String identifier) {
    }

    public record ResendVerificationResponse(
            boolean accepted,
            int expiresInHours,
            String deliveryMode,
            String sandboxPreviewToken,
            String message
    ) {
    }

    public record SetupPasswordRequest(@NotBlank @Size(min = 8, max = 72) String newPassword) {
    }

    public record ChangePasswordRequest(
            @NotBlank @Size(max = 72) String currentPassword,
            @NotBlank @Size(min = 8, max = 72) String newPassword
    ) {
    }

    public record UpdateProfileRequest(
            @NotBlank @Size(min = 2, max = 120) String displayName,
            String email,
            String username,
            String studentCode,
            String role,
            String counterCode,
            String authProvider
    ) {
        public UpdateProfileRequest(String displayName) {
            this(displayName, null, null, null, null, null, null);
        }
    }

    public record RefreshRequest(@Size(max = 4096) String refreshToken) {
    }

    public record LoginResponse(String token, Instant expiresAt, AuthUserView user) {
    }

    public record MeResponse(AuthUserView user) {
    }

    public record SessionProbeResponse(boolean authenticated, boolean canRefresh, AuthUserView user) {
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
