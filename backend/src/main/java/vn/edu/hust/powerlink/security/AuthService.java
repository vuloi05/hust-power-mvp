package vn.edu.hust.powerlink.security;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Executor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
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
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.lending.StudentLendingEventBroker;
import vn.edu.hust.powerlink.mail.PasswordResetMailService;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final String PROD_PROFILE = "prod";
    private static final String ROLE_PREFIX = "ROLE_";
    private static final String ROLE_EXTERNAL_STAFF = "STAFF";
    private static final String MSG_INVALID_LOGIN = "Invalid username or password.";
    private static final String MSG_INVALID_STAFF_LOGIN = "Invalid staff credentials.";
    private static final String MSG_AUTH_REQUIRED = "Authentication required.";
    private static final String MSG_DISABLED_ACCOUNT = "Account is disabled.";
    private static final String MSG_CURRENT_PASSWORD_INVALID = "Current password is incorrect.";
    private static final String MSG_PASSWORD_REUSE = "New password must differ from current password.";
    private static final String FIELD_USERNAME = "username";
    private static final String FIELD_PASSWORD = "password";
    private static final String FIELD_CURRENT_PASSWORD = "currentPassword";
    private static final String FIELD_EMAIL = "email";
    private static final String FIELD_NEW_PASSWORD = "newPassword";
    private static final String FIELD_REFRESH_TOKEN = "refreshToken";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_DISPLAY_NAME = "displayName";
    private static final String MSG_READ_ONLY_FIELD = "field is read-only and cannot be modified";
    private static final int MIN_DISPLAY_NAME_LENGTH = 2;
    private static final int MAX_DISPLAY_NAME_LENGTH = 120;

    private final AppUserRepository appUserRepository;
    private final StaffUserRepository staffUserRepository;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;
    private final RefreshTokenService refreshTokenService;
    private final PowerlinkSecurityProperties securityProperties;
    private final Environment environment;
    private final Clock clock;
    private final AuthRateLimiter authRateLimiter;
    private final UserRefreshTokenRepository refreshTokenRepository;
    private final PasswordResetTokenRepository passwordResetTokenRepository;
    private final PasswordResetMailService passwordResetMailService;
    private final CloudinaryAvatarService cloudinaryAvatarService;
    private final StudentLendingEventBroker studentLendingEventBroker;
    private final Executor mailExecutor;

    public AuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            RefreshTokenService refreshTokenService,
            PowerlinkSecurityProperties securityProperties,
            Environment environment,
            Clock clock,
            AuthRateLimiter authRateLimiter,
            UserRefreshTokenRepository refreshTokenRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            PasswordResetMailService passwordResetMailService,
            CloudinaryAvatarService cloudinaryAvatarService,
            StudentLendingEventBroker studentLendingEventBroker
    ) {
        this.appUserRepository = appUserRepository;
        this.staffUserRepository = staffUserRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
        this.refreshTokenService = refreshTokenService;
        this.securityProperties = securityProperties;
        this.environment = environment;
        this.clock = clock;
        this.authRateLimiter = authRateLimiter;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.passwordResetMailService = passwordResetMailService;
        this.cloudinaryAvatarService = cloudinaryAvatarService;
        this.studentLendingEventBroker = studentLendingEventBroker;
        this.mailExecutor = createVirtualThreadExecutor();
    }

    private static Executor createVirtualThreadExecutor() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("auth-mail-");
        executor.setVirtualThreads(true);
        return executor;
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
            if (TokenService.ROLE_STUDENT.equals(account.getRole()) && !account.isEmailVerified()) {
                throw new EmailNotVerifiedException("Email address must be verified before signing in.");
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
    public AuthSessionResult setupPassword(Authentication authentication, String newPassword) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        InputGuards.rejectNullBytes(FIELD_NEW_PASSWORD, newPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_NEW_PASSWORD, newPassword);
        String username = extractSubject(authentication);
        if (username == null || username.isBlank()) {
            throw new UnauthorizedStaffException("Account not found for password setup.");
        }
        AppUserEntity user = appUserRepository.findByUsernameForUpdate(username)
                .orElseThrow(() -> new UnauthorizedStaffException("Account not found for password setup."));
        if (!user.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        boolean hasExistingLocalHash = user.getPasswordHash() != null
                && !user.getPasswordHash().isBlank()
                && !StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH.equals(user.getPasswordHash());
        if (!user.isMustSetPassword() || hasExistingLocalHash) {
            throw new ForbiddenScopeException(
                    "Password setup is only permitted for accounts pending initial password setup."
            );
        }

        Instant now = Instant.now(clock);
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setMustSetPassword(false);
        user.setAuthProvider(AppUserEntity.PROVIDER_LOCAL);
        user.setTokenVersion(user.getTokenVersion() + 1L);
        user.setUpdatedAt(now);
        appUserRepository.saveAndFlush(user);

        refreshTokenService.revokeAllForUserId(user.getId());
        tokenService.revokeAllForUser(user.getUsername());
        scheduleSseDisconnectAfterCommit(user.getStudentCode());

        AppUserAccountView updatedView = appUserRepository.findAccountById(user.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(updatedView);
        return new AuthSessionResult(pair.accessToken(), pair.refreshToken(), toAuthUserView(updatedView));
    }

    @Transactional
    public AuthUserView updateProfile(
            Authentication authentication,
            AuthController.UpdateProfileRequest request
    ) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getPrincipal() == null) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        rejectImmutableProfileFields(request);
        InputGuards.rejectNullBytes(FIELD_DISPLAY_NAME, request.displayName());
        InputGuards.rejectControlChars(FIELD_DISPLAY_NAME, request.displayName());
        String trimmedDisplayName = request.displayName() == null ? "" : request.displayName().trim();
        if (trimmedDisplayName.length() < MIN_DISPLAY_NAME_LENGTH
                || trimmedDisplayName.length() > MAX_DISPLAY_NAME_LENGTH) {
            throw new BadRequestException(
                    "Display name must be between 2 and 120 characters.",
                    List.of(new FieldViolation(FIELD_DISPLAY_NAME, "size must be between 2 and 120"))
            );
        }

        String subject = extractSubject(authentication);
        if (subject == null || subject.isBlank()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }

        Optional<AppUserEntity> userOpt = appUserRepository.findByUsernameForUpdate(subject);
        if (userOpt.isEmpty()) {
            if (authentication.getPrincipal() instanceof StaffPrincipal) {
                throw new ConflictException(
                        "INVALID_STATE_TRANSITION",
                        "Profile editing is unavailable for legacy counter-only accounts."
                );
            }
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }

        AppUserEntity user = userOpt.get();
        if (!user.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }

        Instant now = Instant.now(clock);
        user.setDisplayName(trimmedDisplayName);
        user.setUpdatedAt(now);
        appUserRepository.saveAndFlush(user);

        AppUserAccountView updatedView = appUserRepository.findAccountById(user.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        log.info("AUDIT event=UPDATE_PROFILE userId={} username={}", user.getId(), user.getUsername());
        return toAuthUserView(updatedView);
    }

    @Transactional
    public AuthSessionResult changePassword(
            Authentication authentication,
            String currentPassword,
            String newPassword,
            String language
    ) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getPrincipal() == null) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        InputGuards.rejectNullBytes(FIELD_CURRENT_PASSWORD, currentPassword);
        InputGuards.rejectControlChars(FIELD_CURRENT_PASSWORD, currentPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_CURRENT_PASSWORD, currentPassword);
        InputGuards.rejectNullBytes(FIELD_NEW_PASSWORD, newPassword);
        InputGuards.rejectControlChars(FIELD_NEW_PASSWORD, newPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_NEW_PASSWORD, newPassword);

        String subject = extractSubject(authentication);
        if (subject == null || subject.isBlank()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        authRateLimiter.checkChangePasswordIdentifier(subject);

        Optional<AppUserEntity> appUserOpt = appUserRepository.findByUsernameForUpdate(subject);
        if (appUserOpt.isPresent()) {
            return changeAppUserPassword(appUserOpt.get(), currentPassword, newPassword, language);
        }

        if (authentication.getPrincipal() instanceof StaffPrincipal staffPrincipal) {
            return changeLegacyStaffPassword(staffPrincipal, currentPassword, newPassword);
        }
        throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
    }

    private AuthSessionResult changeAppUserPassword(
            AppUserEntity user,
            String currentPassword,
            String newPassword,
            String language
    ) {
        if (!user.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        if (user.isMustSetPassword()
                || user.getPasswordHash() == null
                || user.getPasswordHash().isBlank()
                || StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH.equals(user.getPasswordHash())) {
            throw new ConflictException(
                    "PASSWORD_SETUP_REQUIRED",
                    "Initial password setup is required before changing password."
            );
        }
        if (!StaffBootstrapInitializer.matchesUsableHash(passwordEncoder, currentPassword, user.getPasswordHash())) {
            throw new InvalidCredentialsException(
                    "CURRENT_PASSWORD_INVALID",
                    "current-password-invalid",
                    MSG_CURRENT_PASSWORD_INVALID
            );
        }
        if (newPassword.equals(currentPassword) || passwordEncoder.matches(newPassword, user.getPasswordHash())) {
            throw new BadRequestException(
                    "PASSWORD_REUSE",
                    "password-reuse",
                    MSG_PASSWORD_REUSE,
                    List.of(new FieldViolation(FIELD_NEW_PASSWORD, "must differ from current password"))
            );
        }
        PasswordPolicyValidator.validateNewPassword(newPassword, user.getUsername(), user.getStudentCode());

        Instant now = Instant.now(clock);
        String encodedHash = passwordEncoder.encode(newPassword);
        user.setPasswordHash(encodedHash);
        user.setMustSetPassword(false);
        user.setTokenVersion(user.getTokenVersion() + 1L);
        user.setUpdatedAt(now);
        appUserRepository.saveAndFlush(user);

        staffUserRepository.findByUsername(user.getUsername()).ifPresent(staffUser -> {
            staffUser.setPasswordHash(encodedHash);
            staffUserRepository.save(staffUser);
        });
        refreshTokenRepository.revokeAllActiveByUserId(user.getId(), now);
        passwordResetTokenRepository.invalidateAllActiveByUserId(user.getId(), now);
        // Revoke existing JWT sequences BEFORE minting the fresh current-session token pair.
        tokenService.revokeAllForUser(user.getUsername());
        scheduleSseDisconnectAfterCommit(user.getStudentCode());

        AppUserAccountView updatedView = appUserRepository.findAccountById(user.getId())
                .orElseThrow(() -> new InvalidCredentialsException(MSG_AUTH_REQUIRED));
        RefreshTokenService.TokenPair pair = refreshTokenService.issueTokenPair(updatedView);
        log.info("AUDIT event=CHANGE_PASSWORD userId={} username={} role={}",
                user.getId(), user.getUsername(), user.getRole());

        schedulePasswordChangedNotification(user.getEmail(), user.getDisplayName(), language);
        return new AuthSessionResult(pair.accessToken(), pair.refreshToken(), toAuthUserView(updatedView));
    }

    private AuthSessionResult changeLegacyStaffPassword(
            StaffPrincipal principal,
            String currentPassword,
            String newPassword
    ) {
        StaffUserEntity staff = staffUserRepository.findByUsernameForUpdate(principal.username())
                .filter(candidate -> candidate.isActive())
                .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
        if (!StaffBootstrapInitializer.matchesUsableHash(passwordEncoder, currentPassword, staff.getPasswordHash())) {
            throw new InvalidCredentialsException(
                    "CURRENT_PASSWORD_INVALID",
                    "current-password-invalid",
                    MSG_CURRENT_PASSWORD_INVALID
            );
        }
        if (newPassword.equals(currentPassword) || passwordEncoder.matches(newPassword, staff.getPasswordHash())) {
            throw new BadRequestException(
                    "PASSWORD_REUSE",
                    "password-reuse",
                    MSG_PASSWORD_REUSE,
                    List.of(new FieldViolation(FIELD_NEW_PASSWORD, "must differ from current password"))
            );
        }
        PasswordPolicyValidator.validateNewPassword(newPassword, staff.getUsername(), null);

        staff.setPasswordHash(passwordEncoder.encode(newPassword));
        staffUserRepository.saveAndFlush(staff);
        tokenService.revokeAllForUser(staff.getUsername());

        StaffAccountView staffAccount = staffUserRepository.findAccountByUsername(staff.getUsername())
                .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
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
                false,
                null
        );
        log.info("AUDIT event=CHANGE_PASSWORD_LEGACY_STAFF username={}", staff.getUsername());
        return new AuthSessionResult(staffToken, null, staffView);
    }

    private void schedulePasswordChangedNotification(String email, String displayName, String language) {
        if (email == null || email.isBlank()) {
            return;
        }
        String mode = passwordResetMailService.effectiveMailMode();
        if (PasswordResetMailService.MODE_DISABLED.equals(mode)) {
            return;
        }
        if (PasswordResetMailService.MODE_SMTP.equals(mode)) {
            PostCommitCacheEvictor.runAfterCommit(() -> mailExecutor.execute(() -> {
                try {
                    passwordResetMailService.dispatchPasswordChangedNotification(email, displayName, language);
                } catch (RuntimeException ex) {
                    log.warn("Async password changed SMTP notification failed type={}",
                            ex.getClass().getSimpleName());
                }
            }));
            return;
        }
        PostCommitCacheEvictor.runAfterCommit(
                () -> passwordResetMailService.dispatchPasswordChangedNotification(email, displayName, language)
        );
    }

    private static void rejectImmutableProfileFields(AuthController.UpdateProfileRequest request) {
        List<FieldViolation> violations = new java.util.ArrayList<>();
        if (request.email() != null) {
            violations.add(new FieldViolation(FIELD_EMAIL, MSG_READ_ONLY_FIELD));
        }
        if (request.username() != null) {
            violations.add(new FieldViolation(FIELD_USERNAME, MSG_READ_ONLY_FIELD));
        }
        if (request.studentCode() != null) {
            violations.add(new FieldViolation(FIELD_STUDENT_CODE, MSG_READ_ONLY_FIELD));
        }
        if (request.role() != null) {
            violations.add(new FieldViolation("role", MSG_READ_ONLY_FIELD));
        }
        if (request.counterCode() != null) {
            violations.add(new FieldViolation("counterCode", MSG_READ_ONLY_FIELD));
        }
        if (request.authProvider() != null) {
            violations.add(new FieldViolation("authProvider", MSG_READ_ONLY_FIELD));
        }
        if (!violations.isEmpty()) {
            throw new BadRequestException("Read-only profile fields cannot be modified.", violations);
        }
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
        Set<String> studentCodesToDisconnect = new LinkedHashSet<>();
        for (String rawToken : rawAccessTokens) {
            tokenService.verify(rawToken).ifPresent(
                    verified -> collectLogoutTarget(verified, subjectsToRevoke, studentCodesToDisconnect)
            );
            tokenService.revoke(rawToken);
        }
        if (rawRefreshToken != null && !rawRefreshToken.isBlank()) {
            tokenService.verifyRefreshToken(rawRefreshToken).ifPresent(
                    verified -> collectLogoutTarget(verified, subjectsToRevoke, studentCodesToDisconnect)
            );
            refreshTokenService.revokeByRawRefreshToken(rawRefreshToken);
        }
        if (!subjectsToRevoke.isEmpty()) {
            Instant now = Instant.now(clock);
            for (String subject : subjectsToRevoke) {
                appUserRepository.incrementTokenVersionByUsername(subject, now);
                tokenService.revokeAllForUser(subject);
            }
        }
        for (String studentCode : studentCodesToDisconnect) {
            scheduleSseDisconnectAfterCommit(studentCode);
        }
    }

    private void collectLogoutTarget(
            TokenService.VerifiedToken verified,
            Set<String> subjectsToRevoke,
            Set<String> studentCodesToDisconnect
    ) {
        subjectsToRevoke.add(verified.subject());
        if (verified.studentCode() != null && !verified.studentCode().isBlank()) {
            studentCodesToDisconnect.add(verified.studentCode().trim());
            return;
        }
        if (TokenService.ROLE_STUDENT.equals(verified.role())
                && verified.subject() != null
                && !verified.subject().isBlank()) {
            String resolvedStudentCode = appUserRepository.findAccountByUsername(verified.subject())
                    .map(account -> account.getStudentCode())
                    .filter(code -> code != null && !code.isBlank())
                    .map(code -> code.trim())
                    .orElse(verified.subject().trim());
            studentCodesToDisconnect.add(resolvedStudentCode);
        }
    }

    private void scheduleSseDisconnectAfterCommit(String studentCode) {
        if (studentCode == null || studentCode.isBlank()) {
            return;
        }
        String normalizedCode = studentCode.trim();
        PostCommitCacheEvictor.runAfterCommit(
                () -> studentLendingEventBroker.disconnectStudent(normalizedCode)
        );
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
        if (authentication == null) {
            throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
        }
        Object principal = authentication.getPrincipal();
        if (principal == null) {
            throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
        }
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
            default -> throw new InvalidCredentialsException(MSG_AUTH_REQUIRED);
        };
    }

    public AuthProvidersView getProviders() {
        boolean isProd = environment != null && environment.matchesProfiles(PROD_PROFILE);
        boolean demoQuickLogin = !isProd && securityProperties.demoSeedAuthEnabled();
        boolean avatarUploadEnabled = cloudinaryAvatarService.isConfigured();
        return new AuthProvidersView(
                securityProperties.registrationEnabled(),
                demoQuickLogin,
                avatarUploadEnabled,
                securityProperties.effectiveAllowedHustEmailDomains()
        );
    }

    private static String extractSubject(Authentication authentication) {
        Object principal = authentication.getPrincipal();
        if (principal == null) {
            return authentication.getName();
        }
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
                account.isMustSetPassword(),
                account.getAvatarUrl()
        );
    }

    public static String toExternalRole(String role) {
        if (role != null && role.startsWith(ROLE_PREFIX)) {
            return role.substring(ROLE_PREFIX.length());
        }
        return role;
    }

    public record AuthSessionResult(
            TokenService.IssuedToken accessToken,
            TokenService.IssuedToken refreshToken,
            AuthUserView user
    ) {
    }

    public record StaffLoginResult(
            String token,
            String role,
            String counterCode,
            Instant expiresAt
    ) {
    }

    public record AuthProvidersView(
            boolean registrationEnabled,
            boolean demoQuickLoginEnabled,
            boolean avatarUploadEnabled,
            List<String> allowedEmailDomains
    ) {
        public AuthProvidersView {
            allowedEmailDomains = allowedEmailDomains == null ? List.of() : List.copyOf(allowedEmailDomains);
        }
    }
}
