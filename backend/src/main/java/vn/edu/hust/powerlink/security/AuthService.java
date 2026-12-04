package vn.edu.hust.powerlink.security;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.common.validation.StudentCodeValidator;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@Service
public class AuthService {

    private static final String ROLE_PREFIX = "ROLE_";
    private static final String ROLE_EXTERNAL_STUDENT = "STUDENT";
    private static final String ROLE_EXTERNAL_STAFF = "STAFF";
    private static final String CODE_DUPLICATE_USER = "DUPLICATE_USER";
    private static final String MSG_INVALID_LOGIN = "Invalid username or password.";
    private static final String MSG_INVALID_STAFF_LOGIN = "Invalid staff credentials.";
    private static final String MSG_AUTH_REQUIRED = "Authentication required.";
    private static final String MSG_DISABLED_ACCOUNT = "Account is disabled.";
    private static final String FIELD_USERNAME = "username";
    private static final String FIELD_PASSWORD = "password";
    private static final String FIELD_EMAIL = "email";
    private static final String FIELD_NEW_PASSWORD = "newPassword";
    private static final String FIELD_REFRESH_TOKEN = "refreshToken";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_DISPLAY_NAME = "displayName";
    private static final int GOOGLE_CODE_PREFIX_LEN = 10;
    private static final int GOOGLE_FALLBACK_LEN = 12;
    private static final int MIN_DISPLAY_NAME_LENGTH = 2;
    private static final int MAX_DISPLAY_NAME_LENGTH = 120;
    private static final int MAX_AVATAR_URL_LENGTH = 500;

    private final AppUserRepository appUserRepository;
    private final StaffUserRepository staffUserRepository;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;
    private final RefreshTokenService refreshTokenService;
    private final GoogleOAuthService googleOAuthService;
    private final PowerlinkSecurityProperties securityProperties;
    private final Clock clock;
    private final AuthRateLimiter authRateLimiter;

    public AuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            RefreshTokenService refreshTokenService,
            GoogleOAuthService googleOAuthService,
            PowerlinkSecurityProperties securityProperties,
            Clock clock
    ) {
        this(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                tokenService,
                refreshTokenService,
                googleOAuthService,
                securityProperties,
                clock,
                AuthRateLimiter.disabled()
        );
    }

    @Autowired
    public AuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            RefreshTokenService refreshTokenService,
            GoogleOAuthService googleOAuthService,
            PowerlinkSecurityProperties securityProperties,
            Clock clock,
            AuthRateLimiter authRateLimiter
    ) {
        this.appUserRepository = appUserRepository;
        this.staffUserRepository = staffUserRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
        this.refreshTokenService = refreshTokenService;
        this.googleOAuthService = googleOAuthService;
        this.securityProperties = securityProperties;
        this.clock = clock;
        this.authRateLimiter = authRateLimiter;
    }

    @Transactional
    public AuthSessionResult login(String rawUsername, String rawPassword) {
        InputGuards.rejectNullBytes(FIELD_USERNAME, rawUsername);
        InputGuards.rejectNullBytes(FIELD_PASSWORD, rawPassword);
        String normalizedIdentifier = rawUsername == null ? "" : rawUsername.trim();
        if (normalizedIdentifier.isEmpty()) {
            throw new InvalidCredentialsException(MSG_INVALID_LOGIN);
        }
        authRateLimiter.checkLoginIdentifier(normalizedIdentifier);
        InputGuards.rejectOversizedPasswordBytes(FIELD_PASSWORD, rawPassword);
        Optional<AppUserAccountView> appAccount = resolveAppUserForLogin(normalizedIdentifier);
        if (appAccount.isPresent()) {
            AppUserAccountView account = appAccount.get();
            if (!account.isEnabled()
                    || !StaffBootstrapInitializer.matchesUsableHash(
                            passwordEncoder, rawPassword, account.getPasswordHash())) {
                throw new InvalidCredentialsException(MSG_INVALID_LOGIN);
            }
            RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(account);
            return new AuthSessionResult(
                    pair.accessToken(),
                    pair.refreshToken(),
                    toAuthUserView(account)
            );
        }

        StaffAccountView staffAccount = staffUserRepository.findAccountByUsername(normalizedIdentifier)
                .filter(account -> account.isActive())
                .filter(account -> StaffBootstrapInitializer.matchesUsableHash(
                        passwordEncoder, rawPassword, account.getPasswordHash()))
                .orElseThrow(() -> new InvalidCredentialsException(MSG_INVALID_LOGIN));
        TokenService.IssuedToken staffToken = tokenService.issueStaffToken(
                staffAccount.getUsername(),
                staffAccount.getCounterCode()
        );
        AuthUserView staffView = new AuthUserView(
                null,
                staffAccount.getUsername(),
                toExternalRole(staffAccount.getRole()),
                staffAccount.getUsername(),
                null,
                null,
                staffAccount.getCounterId(),
                staffAccount.getCounterCode(),
                AppUserEntity.PROVIDER_LOCAL,
                false
        );
        return new AuthSessionResult(staffToken, null, staffView);
    }

    private Optional<AppUserAccountView> resolveAppUserForLogin(String identifier) {
        Optional<AppUserAccountView> byUsername = appUserRepository.findAccountByUsername(identifier);
        if (byUsername.isPresent()) {
            return byUsername;
        }
        List<AppUserAccountView> byStudentCode = appUserRepository.findAccountsByStudentCode(identifier);
        if (byStudentCode.size() > 1) {
            throw new InvalidCredentialsException(MSG_INVALID_LOGIN);
        }
        if (byStudentCode.size() == 1) {
            return Optional.of(byStudentCode.getFirst());
        }
        List<AppUserAccountView> byEmail = appUserRepository.findAccountsByEmailLower(
                identifier.toLowerCase(Locale.ROOT)
        );
        if (byEmail.size() > 1) {
            throw new InvalidCredentialsException(MSG_INVALID_LOGIN);
        }
        return byEmail.isEmpty() ? Optional.empty() : Optional.of(byEmail.getFirst());
    }

    @Transactional
    public AuthSessionResult registerStudent(
            String rawUsername,
            String rawStudentCode,
            String rawDisplayName,
            String rawEmail,
            String rawPassword
    ) {
        if (!securityProperties.registrationEnabled()) {
            throw new ForbiddenScopeException("Self-registration is currently disabled.");
        }
        InputGuards.rejectNullBytes(FIELD_USERNAME, rawUsername);
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, rawStudentCode);
        InputGuards.rejectNullBytes(FIELD_DISPLAY_NAME, rawDisplayName);
        InputGuards.rejectNullBytes(FIELD_EMAIL, rawEmail);
        InputGuards.rejectNullBytes(FIELD_PASSWORD, rawPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_PASSWORD, rawPassword);

        String resolvedCode = resolveRegistrationCode(rawUsername, rawStudentCode);
        String normalizedEmail = normalizeEmail(rawEmail);
        String trimmedDisplayName = rawDisplayName == null ? "" : rawDisplayName.trim();
        if (trimmedDisplayName.length() < MIN_DISPLAY_NAME_LENGTH
                || trimmedDisplayName.length() > MAX_DISPLAY_NAME_LENGTH) {
            throw new BadRequestException(
                    "Display name must be between 2 and 120 characters.",
                    List.of(new FieldViolation(FIELD_DISPLAY_NAME, "size must be between 2 and 120"))
            );
        }

        if (appUserRepository.existsByUsernameOrStudentCode(resolvedCode, resolvedCode)
                || staffUserRepository.findAccountByUsername(resolvedCode).isPresent()) {
            throw new ConflictException(CODE_DUPLICATE_USER, "Student code or username is already registered.");
        }
        if (normalizedEmail != null && appUserRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ConflictException(CODE_DUPLICATE_USER, "Email address is already registered.");
        }

        Instant now = Instant.now(clock);
        AppUserEntity entity = new AppUserEntity(
                resolvedCode,
                passwordEncoder.encode(rawPassword),
                TokenService.ROLE_STUDENT,
                trimmedDisplayName,
                resolvedCode,
                null,
                true,
                now,
                now
        );
        entity.setEmail(normalizedEmail);
        entity.setAuthProvider(AppUserEntity.PROVIDER_LOCAL);
        entity.setMustSetPassword(false);
        entity.setTokenVersion(1L);

        AppUserEntity saved;
        try {
            saved = appUserRepository.saveAndFlush(entity);
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(
                        CODE_DUPLICATE_USER,
                        "Username, student code, or email already exists."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }

        AppUserAccountView view = appUserRepository.findAccountById(saved.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(view);
        return new AuthSessionResult(pair.accessToken(), pair.refreshToken(), toAuthUserView(view));
    }

    @Transactional
    public AuthSessionResult authenticateGoogle(GoogleOAuthService.GoogleIdentity identity) {
        Instant now = Instant.now(clock);
        Optional<AppUserEntity> bySub = appUserRepository.findByGoogleSub(identity.sub());
        AppUserEntity target;
        if (bySub.isPresent()) {
            target = updateExistingGoogleUser(bySub.get(), identity, now);
        } else {
            Optional<AppUserEntity> byEmail = appUserRepository.findByEmailIgnoreCase(identity.email());
            if (byEmail.isPresent()) {
                target = linkGoogleIdentity(byEmail.get(), identity, now);
            } else {
                target = createGoogleStudent(identity, now);
            }
        }

        AppUserAccountView view = appUserRepository.findAccountById(target.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(view);
        return new AuthSessionResult(pair.accessToken(), pair.refreshToken(), toAuthUserView(view));
    }

    @Transactional
    public AuthSessionResult setupPassword(Authentication authentication, String newPassword) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        if (authentication.getPrincipal() instanceof StudentPrincipal student && student.demoStudentSession()) {
            throw new ForbiddenScopeException(
                    "Password setup is not allowed for ephemeral student-session tokens."
            );
        }
        InputGuards.rejectNullBytes(FIELD_NEW_PASSWORD, newPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_NEW_PASSWORD, newPassword);
        String username = extractSubject(authentication);
        AppUserEntity user = appUserRepository.findByUsernameForUpdate(username)
                .orElseThrow(() -> new UnauthorizedStaffException("Account not found for password setup."));
        if (!user.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        if (!user.isMustSetPassword()
                || (user.getPasswordHash() != null && !user.getPasswordHash().isBlank())) {
            throw new ForbiddenScopeException(
                    "Password setup is only permitted for accounts pending initial password setup."
            );
        }

        Instant now = Instant.now(clock);
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setMustSetPassword(false);
        if (AppUserEntity.PROVIDER_GOOGLE.equals(user.getAuthProvider())) {
            user.setAuthProvider(AppUserEntity.PROVIDER_LOCAL_AND_GOOGLE);
        }
        user.setTokenVersion(user.getTokenVersion() + 1L);
        user.setUpdatedAt(now);
        appUserRepository.saveAndFlush(user);

        refreshTokenService.revokeAllForUserId(user.getId());
        tokenService.revokeAllForUser(user.getUsername());

        AppUserAccountView updatedView = appUserRepository.findAccountById(user.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(updatedView);
        return new AuthSessionResult(pair.accessToken(), pair.refreshToken(), toAuthUserView(updatedView));
    }

    public AuthSessionResult refresh(String rawRefreshToken) {
        InputGuards.rejectNullBytes(FIELD_REFRESH_TOKEN, rawRefreshToken);
        RefreshTokenService.RotatedTokenPair rotated = refreshTokenService.rotateRefreshToken(rawRefreshToken);
        return new AuthSessionResult(
                rotated.accessToken(),
                rotated.refreshToken(),
                toAuthUserView(rotated.account())
        );
    }

    @Transactional
    public void logout(List<String> rawAccessTokens, String rawRefreshToken) {
        Set<String> subjectsToRevoke = new LinkedHashSet<>();
        for (String rawToken : rawAccessTokens) {
            tokenService.verify(rawToken).ifPresent(verified -> subjectsToRevoke.add(verified.subject()));
            tokenService.revoke(rawToken);
        }
        if (rawRefreshToken != null && !rawRefreshToken.isBlank()) {
            tokenService.verifyRefreshToken(rawRefreshToken)
                    .ifPresent(verified -> subjectsToRevoke.add(verified.subject()));
            refreshTokenService.revokeByRawRefreshToken(rawRefreshToken);
        }
        if (!subjectsToRevoke.isEmpty()) {
            Instant now = Instant.now(clock);
            for (String subject : subjectsToRevoke) {
                appUserRepository.incrementTokenVersionByUsername(subject, now);
                tokenService.revokeAllForUser(subject);
            }
        }
    }

    @Transactional(readOnly = true)
    public StudentSessionResult createStudentSession(String rawStudentCode) {
        if (googleOAuthService.isProdProfileActive() || !securityProperties.demoSeedAuthEnabled()) {
            throw new ForbiddenScopeException(
                    "Ephemeral student session endpoint is disabled in this environment."
            );
        }
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, rawStudentCode);
        String studentCode = rawStudentCode.trim();
        Optional<AppUserAccountView> existingAccount = appUserRepository.findAccountByUsername(studentCode);
        if (existingAccount.isPresent()) {
            AppUserAccountView account = existingAccount.get();
            if (!account.isEnabled() || !TokenService.ROLE_STUDENT.equals(account.getRole())) {
                throw new ForbiddenScopeException(
                        "Student session cannot be issued for non-student or disabled account."
                );
            }
        }
        if (staffUserRepository.findAccountByUsername(studentCode).isPresent()) {
            throw new ForbiddenScopeException("Student session cannot be issued for staff account.");
        }
        long tokenVersion = existingAccount.map(account -> account.getTokenVersion()).orElse(1L);
        TokenService.IssuedToken issued = tokenService.issueStudentToken(studentCode, tokenVersion);
        return new StudentSessionResult(issued.token(), studentCode, issued.expiresAt());
    }

    @Transactional(readOnly = true)
    public StaffLoginResult staffLogin(String rawUsername, String rawPassword) {
        InputGuards.rejectNullBytes(FIELD_USERNAME, rawUsername);
        InputGuards.rejectNullBytes(FIELD_PASSWORD, rawPassword);
        String normalizedUsername = rawUsername.trim();
        authRateLimiter.checkLoginIdentifier(normalizedUsername);
        InputGuards.rejectOversizedPasswordBytes(FIELD_PASSWORD, rawPassword);

        Optional<AppUserAccountView> appAccount = appUserRepository.findAccountByUsername(normalizedUsername);
        if (appAccount.isPresent()) {
            AppUserAccountView account = appAccount.get();
            if (!account.isEnabled()
                    || !TokenService.ROLE_STAFF.equals(account.getRole())
                    || !StaffBootstrapInitializer.matchesUsableHash(
                            passwordEncoder, rawPassword, account.getPasswordHash())) {
                throw new UnauthorizedStaffException(MSG_INVALID_STAFF_LOGIN);
            }
            TokenService.IssuedToken issued = tokenService.issueStaffToken(
                    account.getUsername(),
                    account.getCounterCode(),
                    account.getTokenVersion()
            );
            return new StaffLoginResult(
                    issued.token(),
                    account.getRole(),
                    account.getCounterCode(),
                    issued.expiresAt()
            );
        }

        StaffAccountView account = staffUserRepository.findAccountByUsername(normalizedUsername)
                .filter(staff -> staff.isActive())
                .orElseThrow(() -> new UnauthorizedStaffException(MSG_INVALID_STAFF_LOGIN));

        if (!StaffBootstrapInitializer.matchesUsableHash(
                passwordEncoder, rawPassword, account.getPasswordHash())) {
            throw new UnauthorizedStaffException(MSG_INVALID_STAFF_LOGIN);
        }

        TokenService.IssuedToken issued = tokenService.issueStaffToken(
                account.getUsername(),
                account.getCounterCode()
        );
        return new StaffLoginResult(
                issued.token(),
                account.getRole(),
                account.getCounterCode(),
                issued.expiresAt()
        );
    }

    @Transactional(readOnly = true)
    public AuthUserView resolveAuthenticatedUser(Authentication authentication) {
        Object principal = authentication.getPrincipal();
        String principalRole = switch (principal) {
            case AdminPrincipal _ -> TokenService.ROLE_ADMIN;
            case StaffPrincipal _ -> TokenService.ROLE_STAFF;
            case StudentPrincipal _ -> TokenService.ROLE_STUDENT;
            default -> throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
        };
        String subject = extractSubject(authentication);

        Optional<AppUserAccountView> dbAccount = appUserRepository.findAccountByUsername(subject);
        if (dbAccount.isPresent()) {
            AppUserAccountView account = dbAccount.get();
            if (!account.isEnabled() || !principalRole.equals(account.getRole())) {
                throw new InvalidCredentialsException("Account role or status no longer matches session.");
            }
            return toAuthUserView(account);
        }

        return switch (principal) {
            case StaffPrincipal staff -> {
                StaffAccountView staffAccount = staffUserRepository.findAccountByUsername(staff.username())
                        .filter(account -> account.isActive()
                                && Objects.equals(account.getCounterCode(), staff.counterCode()))
                        .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
                yield new AuthUserView(
                        null,
                        staffAccount.getUsername(),
                        ROLE_EXTERNAL_STAFF,
                        staffAccount.getUsername(),
                        null,
                        null,
                        staffAccount.getCounterId(),
                        staffAccount.getCounterCode(),
                        AppUserEntity.PROVIDER_LOCAL,
                        false
                );
            }
            case StudentPrincipal student -> {
                if (!student.demoStudentSession()
                        || googleOAuthService.isProdProfileActive()
                        || !securityProperties.demoSeedAuthEnabled()
                        || staffUserRepository.findAccountByUsername(student.studentCode()).isPresent()) {
                    throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
                }
                yield new AuthUserView(
                        null,
                        student.studentCode(),
                        ROLE_EXTERNAL_STUDENT,
                        student.studentCode(),
                        student.studentCode(),
                        null,
                        null,
                        null,
                        AppUserEntity.PROVIDER_LOCAL,
                        false
                );
            }
            default -> throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
        };
    }

    public AuthProvidersView getProviders() {
        String googleMode = googleOAuthService.effectiveGoogleMode();
        boolean googleEnabled = !GoogleOAuthService.MODE_DISABLED.equals(googleMode);
        boolean demoQuickLogin = !googleOAuthService.isProdProfileActive()
                && securityProperties.demoSeedAuthEnabled();
        return new AuthProvidersView(
                googleEnabled,
                googleMode,
                securityProperties.registrationEnabled(),
                demoQuickLogin
        );
    }

    private AppUserEntity updateExistingGoogleUser(
            AppUserEntity existing,
            GoogleOAuthService.GoogleIdentity identity,
            Instant now
    ) {
        if (!existing.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        if (!TokenService.ROLE_STUDENT.equals(existing.getRole())) {
            throw new ForbiddenScopeException("Google Sign-In is restricted to student accounts.");
        }
        String safeAvatarUrl = truncate(identity.avatarUrl(), MAX_AVATAR_URL_LENGTH);
        if (safeAvatarUrl != null && !safeAvatarUrl.equals(existing.getAvatarUrl())) {
            existing.setAvatarUrl(safeAvatarUrl);
            existing.setUpdatedAt(now);
            return appUserRepository.saveAndFlush(existing);
        }
        return existing;
    }

    private AppUserEntity linkGoogleIdentity(
            AppUserEntity existing,
            GoogleOAuthService.GoogleIdentity identity,
            Instant now
    ) {
        if (!TokenService.ROLE_STUDENT.equals(existing.getRole())) {
            throw new ForbiddenScopeException("Google Sign-In cannot be linked to staff or admin accounts.");
        }
        if (!existing.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        boolean wasUnverifiedLocal = AppUserEntity.PROVIDER_LOCAL.equals(existing.getAuthProvider());
        existing.setGoogleSub(identity.sub());
        if (wasUnverifiedLocal) {
            // Clear unverified local password and revoke prior sessions to prevent pre-hijacking.
            existing.setPasswordHash(null);
            existing.setAuthProvider(AppUserEntity.PROVIDER_GOOGLE);
            existing.setMustSetPassword(true);
            existing.setTokenVersion(existing.getTokenVersion() + 1L);
        }
        String safeAvatarUrl = truncate(identity.avatarUrl(), MAX_AVATAR_URL_LENGTH);
        if (safeAvatarUrl != null) {
            existing.setAvatarUrl(safeAvatarUrl);
        }
        existing.setUpdatedAt(now);
        AppUserEntity saved = appUserRepository.saveAndFlush(existing);
        if (wasUnverifiedLocal && saved.getId() != null) {
            refreshTokenService.revokeAllForUserId(saved.getId());
            PostCommitCacheEvictor.runAfterCommit(() -> tokenService.revokeAllForUser(saved.getUsername()));
        }
        return saved;
    }

    private AppUserEntity createGoogleStudent(GoogleOAuthService.GoogleIdentity identity, Instant now) {
        String generatedStudentCode = generateUniqueStudentCode(identity.sub());
        String safeDisplayName = truncate(identity.displayName(), MAX_DISPLAY_NAME_LENGTH);
        String safeAvatarUrl = truncate(identity.avatarUrl(), MAX_AVATAR_URL_LENGTH);
        AppUserEntity created = new AppUserEntity(
                generatedStudentCode,
                null,
                TokenService.ROLE_STUDENT,
                safeDisplayName,
                generatedStudentCode,
                null,
                true,
                now,
                now
        );
        created.setEmail(identity.email());
        created.setGoogleSub(identity.sub());
        created.setAuthProvider(AppUserEntity.PROVIDER_GOOGLE);
        created.setMustSetPassword(true);
        created.setTokenVersion(1L);
        created.setAvatarUrl(safeAvatarUrl);
        try {
            return appUserRepository.saveAndFlush(created);
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(
                        CODE_DUPLICATE_USER,
                        "Google account conflicts with an existing user record."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }
    }

    private String resolveRegistrationCode(String rawUsername, String rawStudentCode) {
        String username = InputGuards.trimToNull(rawUsername);
        String studentCode = InputGuards.trimToNull(rawStudentCode);
        String resolved = studentCode != null ? studentCode : username;
        if (resolved == null) {
            throw new BadRequestException(
                    "Student code is required.",
                    List.of(new FieldViolation(FIELD_STUDENT_CODE, "must not be blank"))
            );
        }
        if (username != null && studentCode != null && !username.equals(studentCode)) {
            throw new BadRequestException(
                    "username and studentCode must match for student registration.",
                    List.of(new FieldViolation(FIELD_STUDENT_CODE, "must match username"))
            );
        }
        if (!StudentCodeValidator.isValidFormat(resolved)) {
            throw new BadRequestException(
                    "Invalid student code format.",
                    List.of(new FieldViolation(FIELD_STUDENT_CODE, "must match HUST student code format"))
            );
        }
        return resolved;
    }

    private String generateUniqueStudentCode(String googleSub) {
        String candidate = "G_" + TokenService.sha256Hex(googleSub).substring(0, GOOGLE_CODE_PREFIX_LEN);
        if (!appUserRepository.existsByUsernameOrStudentCode(candidate, candidate)) {
            return candidate;
        }
        for (int attempt = 0; attempt < 5; attempt++) {
            String fallback = "G_" + UUID.randomUUID().toString().replace("-", "").substring(0, GOOGLE_FALLBACK_LEN);
            if (!appUserRepository.existsByUsernameOrStudentCode(fallback, fallback)) {
                return fallback;
            }
        }
        throw new ConflictException(CODE_DUPLICATE_USER, "Unable to allocate unique student code.");
    }

    private static String extractSubject(Authentication authentication) {
        Object principal = authentication.getPrincipal();
        return switch (principal) {
            case AdminPrincipal admin -> admin.username();
            case StaffPrincipal staff -> staff.username();
            case StudentPrincipal student -> student.studentCode();
            default -> authentication.getName();
        };
    }

    public static AuthUserView toAuthUserView(AppUserAccountView account) {
        return new AuthUserView(
                account.getId(),
                account.getUsername(),
                toExternalRole(account.getRole()),
                account.getDisplayName(),
                account.getStudentCode(),
                account.getEmail(),
                account.getAssignedCounterId(),
                account.getCounterCode(),
                account.getAuthProvider() != null ? account.getAuthProvider() : AppUserEntity.PROVIDER_LOCAL,
                account.isMustSetPassword()
        );
    }

    public static String toExternalRole(String role) {
        if (role != null && role.startsWith(ROLE_PREFIX)) {
            return role.substring(ROLE_PREFIX.length());
        }
        return role;
    }

    private static String normalizeEmail(String rawEmail) {
        String trimmed = InputGuards.trimToNull(rawEmail);
        return trimmed == null ? null : trimmed.toLowerCase(Locale.ROOT);
    }

    private static String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    public record AuthSessionResult(
            TokenService.IssuedToken accessToken,
            TokenService.IssuedToken refreshToken,
            AuthUserView user
    ) {
    }

    public record StudentSessionResult(String token, String studentCode, Instant expiresAt) {
    }

    public record StaffLoginResult(
            String token,
            String role,
            String counterCode,
            Instant expiresAt
    ) {
    }

    public record AuthProvidersView(
            boolean googleEnabled,
            String googleMode,
            boolean registrationEnabled,
            boolean demoQuickLoginEnabled
    ) {
    }
}
