package vn.edu.hust.powerlink.security;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.Executor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.UriComponentsBuilder;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.validation.HustStudentCodeValidator;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.mail.PasswordResetMailService;

@Service
public class EmailVerificationService {

    private static final Logger log = LoggerFactory.getLogger(EmailVerificationService.class);
    private static final int TOKEN_BYTES = 32;
    private static final long SECONDS_PER_HOUR = 3600L;
    private static final int MIN_DISPLAY_NAME_LENGTH = 2;
    private static final int MAX_DISPLAY_NAME_LENGTH = 120;
    private static final int MAX_EMAIL_LENGTH = 160;
    private static final String CODE_EMAIL_VERIFICATION_INVALID = "EMAIL_VERIFICATION_INVALID";
    private static final String SLUG_EMAIL_VERIFICATION_INVALID = "email-verification-invalid";
    private static final String CODE_INVALID_HUST_EMAIL_DOMAIN = "INVALID_HUST_EMAIL_DOMAIN";
    private static final String SLUG_INVALID_HUST_EMAIL_DOMAIN = "invalid-hust-email-domain";
    private static final String FIELD_USERNAME = "username";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_DISPLAY_NAME = "displayName";
    private static final String FIELD_EMAIL = "email";
    private static final String FIELD_PASSWORD = "password";
    private static final String FIELD_IDENTIFIER = "identifier";
    private static final String FIELD_TOKEN = "token";
    private static final String LANG_VI = "vi";
    private static final String LANG_JA = "ja";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final AppUserRepository appUserRepository;
    private final StaffUserRepository staffUserRepository;
    private final EmailVerificationTokenRepository verificationTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final PasswordResetMailService mailService;
    private final PowerlinkSecurityProperties securityProperties;
    private final AuthRateLimiter authRateLimiter;
    private final Clock clock;
    private final TransactionTemplate requiresNewTransaction;
    private final Executor mailExecutor;

    @Autowired
    public EmailVerificationService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            EmailVerificationTokenRepository verificationTokenRepository,
            PasswordEncoder passwordEncoder,
            PasswordResetMailService mailService,
            PowerlinkSecurityProperties securityProperties,
            AuthRateLimiter authRateLimiter,
            Clock clock,
            PlatformTransactionManager transactionManager
    ) {
        this(
                appUserRepository,
                staffUserRepository,
                verificationTokenRepository,
                passwordEncoder,
                mailService,
                securityProperties,
                authRateLimiter,
                clock,
                transactionManager,
                createVirtualThreadExecutor()
        );
    }

    EmailVerificationService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            EmailVerificationTokenRepository verificationTokenRepository,
            PasswordEncoder passwordEncoder,
            PasswordResetMailService mailService,
            PowerlinkSecurityProperties securityProperties,
            AuthRateLimiter authRateLimiter,
            Clock clock,
            PlatformTransactionManager transactionManager,
            Executor mailExecutor
    ) {
        this.appUserRepository = appUserRepository;
        this.staffUserRepository = staffUserRepository;
        this.verificationTokenRepository = verificationTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.mailService = mailService;
        this.securityProperties = securityProperties;
        this.authRateLimiter = authRateLimiter;
        this.clock = clock;
        this.requiresNewTransaction = new TransactionTemplate(transactionManager);
        this.requiresNewTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.mailExecutor = mailExecutor;
    }

    private static Executor createVirtualThreadExecutor() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("email-verify-");
        executor.setVirtualThreads(true);
        return executor;
    }

    public RegisterPendingResult registerStudent(
            String rawUsername,
            String rawStudentCode,
            String rawDisplayName,
            String rawEmail,
            String rawPassword,
            String language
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
        String trimmedDisplayName = rawDisplayName == null ? "" : rawDisplayName.trim();
        if (trimmedDisplayName.length() < MIN_DISPLAY_NAME_LENGTH
                || trimmedDisplayName.length() > MAX_DISPLAY_NAME_LENGTH) {
            throw new BadRequestException(
                    "Display name must be between 2 and 120 characters.",
                    List.of(new FieldViolation(FIELD_DISPLAY_NAME, "size must be between 2 and 120"))
            );
        }
        PasswordPolicyValidator.validateNewPassword(rawPassword, resolvedCode, resolvedCode, FIELD_PASSWORD);
        String normalizedEmail = normalizeAndValidateHustEmail(rawEmail);
        if (!StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(normalizedEmail, resolvedCode)) {
            throw StudentCodeEmailMatcher.mismatchException(FIELD_EMAIL);
        }

        // Always compute BCrypt before opening the short DB transaction for timing parity without holding locks.
        String encodedPasswordHash = passwordEncoder.encode(rawPassword);
        long ttlHours = securityProperties.effectiveEmailVerificationTtlHours();

        RegistrationOutcome outcome;
        try {
            outcome = requiresNewTransaction.execute(status -> {
                Instant now = Instant.now(clock);
                if (staffUserRepository.findAccountByUsername(resolvedCode).isPresent()) {
                    return RegistrationOutcome.alreadyRegistered();
                }
                // Lock matching candidate rows in ascending ID order before checking stale takeover.
                List<AppUserEntity> conflicts = appUserRepository
                        .findConflictsForRegistrationForUpdate(resolvedCode, normalizedEmail);
                if (!conflicts.isEmpty()) {
                    boolean hasVerifiedOrPrivileged = conflicts.stream()
                            .anyMatch(user -> user.isEmailVerified()
                                    || !TokenService.ROLE_STUDENT.equals(user.getRole()));
                    if (hasVerifiedOrPrivileged) {
                        return RegistrationOutcome.alreadyRegistered();
                    }
                    List<Long> conflictIds = conflicts.stream()
                            .map(user -> user.getId())
                            .toList();
                    if (verificationTokenRepository.existsActiveTokenForAnyUser(conflictIds, now)) {
                        return RegistrationOutcome.activePendingNoop();
                    }
                    appUserRepository.deleteAll(conflicts);
                    appUserRepository.flush();
                }

                AppUserEntity entity = new AppUserEntity(
                        resolvedCode,
                        encodedPasswordHash,
                        TokenService.ROLE_STUDENT,
                        trimmedDisplayName,
                        resolvedCode,
                        null,
                        true,
                        now,
                        now
                );
                entity.setEmail(normalizedEmail);
                entity.setEmailVerified(false);
                entity.setEmailVerifiedAt(null);
                entity.setAuthProvider(AppUserEntity.PROVIDER_LOCAL);
                entity.setMustSetPassword(false);
                entity.setTokenVersion(1L);

                AppUserEntity saved = appUserRepository.saveAndFlush(entity);

                String rawToken = generateVerificationToken();
                EmailVerificationTokenEntity tokenEntity = new EmailVerificationTokenEntity(
                        saved.getId(),
                        TokenService.sha256Hex(rawToken),
                        now,
                        now.plusSeconds(ttlHours * SECONDS_PER_HOUR)
                );
                verificationTokenRepository.saveAndFlush(tokenEntity);
                return RegistrationOutcome.issued(new IssuedVerificationContext(
                        saved.getId(),
                        resolvedCode,
                        normalizedEmail,
                        trimmedDisplayName,
                        rawToken
                ));
            });
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                log.debug("Concurrent registration race lost for studentCode={}", resolvedCode);
                outcome = RegistrationOutcome.activePendingNoop();
            } else {
                throw ex;
            }
        }

        if (outcome == null) {
            throw new IllegalStateException("Registration transaction returned null outcome.");
        }

        String effectiveMode = mailService.effectiveMailMode();
        String previewToken = null;
        if (outcome.type() == RegistrationOutcomeType.NEW_OR_TAKEOVER) {
            IssuedVerificationContext issued = outcome.issued();
            String verificationUrl = buildVerificationUrl(issued.rawToken());
            if (PasswordResetMailService.MODE_SMTP.equals(effectiveMode)) {
                mailExecutor.execute(() -> dispatchSmtpSafely(issued, verificationUrl, ttlHours, language));
            } else {
                PasswordResetMailService.DispatchResult dispatch = mailService.dispatchEmailVerificationLink(
                        issued.email(),
                        issued.displayName(),
                        verificationUrl,
                        issued.rawToken(),
                        ttlHours,
                        language
                );
                effectiveMode = dispatch.deliveryMode();
                if (!mailService.isProdProfileActive()
                        && PasswordResetMailService.MODE_SANDBOX.equals(effectiveMode)) {
                    previewToken = dispatch.sandboxPreviewCode();
                }
            }
            log.info("AUDIT event=REGISTER_PENDING userId={} studentCode={}",
                    issued.userId(), issued.studentCode());
        } else if (outcome.type() == RegistrationOutcomeType.ALREADY_REGISTERED_NOTICE) {
            if (PasswordResetMailService.MODE_SMTP.equals(effectiveMode)) {
                mailExecutor.execute(() -> dispatchAlreadyRegisteredSmtpSafely(
                        normalizedEmail, trimmedDisplayName, language));
            } else {
                PasswordResetMailService.DispatchResult dispatch = mailService.dispatchAlreadyRegisteredNotice(
                        normalizedEmail,
                        trimmedDisplayName,
                        language
                );
                effectiveMode = dispatch.deliveryMode();
            }
        }

        return new RegisterPendingResult(
                true,
                resolvedCode,
                maskEmail(normalizedEmail),
                effectiveMode,
                previewToken,
                (int) ttlHours,
                localizedPendingMessage(language)
        );
    }

    public VerifyEmailResult verifyEmail(String rawToken, String language) {
        InputGuards.rejectNullBytes(FIELD_TOKEN, rawToken);
        String trimmedToken = InputGuards.trimToNull(rawToken);
        if (trimmedToken == null) {
            throw invalidVerificationTokenException();
        }

        String tokenHash = TokenService.sha256Hex(trimmedToken);
        Long verifiedUserId = requiresNewTransaction.execute(status -> {
            Instant now = Instant.now(clock);
            EmailVerificationTokenEntity tokenEntity = verificationTokenRepository
                    .findByTokenHashForUpdate(tokenHash)
                    .orElse(null);
            if (tokenEntity == null
                    || tokenEntity.getUsedAt() != null
                    || !tokenEntity.getExpiresAt().isAfter(now)) {
                return null;
            }
            AppUserEntity user = appUserRepository.findByIdForUpdate(tokenEntity.getUserId()).orElse(null);
            if (user == null || !user.isEnabled()) {
                return null;
            }

            tokenEntity.setUsedAt(now);
            verificationTokenRepository.saveAndFlush(tokenEntity);
            verificationTokenRepository.invalidateAllActiveByUserId(user.getId(), now);

            user.setEmailVerified(true);
            if (user.getEmailVerifiedAt() == null) {
                user.setEmailVerifiedAt(now);
            }
            user.setUpdatedAt(now);
            appUserRepository.saveAndFlush(user);
            return user.getId();
        });

        if (verifiedUserId == null) {
            throw invalidVerificationTokenException();
        }
        log.info("AUDIT event=EMAIL_VERIFIED userId={}", verifiedUserId);
        return new VerifyEmailResult(true, localizedVerifiedMessage(language));
    }

    public ResendVerificationResult resendVerification(String rawIdentifier, String language) {
        InputGuards.rejectNullBytes(FIELD_IDENTIFIER, rawIdentifier);
        String identifier = rawIdentifier == null ? "" : rawIdentifier.trim();
        String effectiveMode = mailService.effectiveMailMode();
        int ttlHours = (int) securityProperties.effectiveEmailVerificationTtlHours();
        String uniformMessage = localizedResentMessage(language);
        if (identifier.isEmpty()) {
            return new ResendVerificationResult(true, ttlHours, effectiveMode, null, uniformMessage);
        }

        authRateLimiter.checkEmailVerificationIdentifier(identifier);

        IssuedVerificationContext issued = requiresNewTransaction.execute(status -> {
            Optional<Long> resolvedUserId = resolveUniqueUserId(identifier);
            if (resolvedUserId.isEmpty()) {
                return null;
            }
            AppUserEntity user = appUserRepository.findByIdForUpdate(resolvedUserId.get()).orElse(null);
            if (user == null
                    || !user.isEnabled()
                    || !TokenService.ROLE_STUDENT.equals(user.getRole())
                    || user.isEmailVerified()
                    || user.getEmail() == null
                    || user.getEmail().isBlank()) {
                return null;
            }
            Instant now = Instant.now(clock);
            verificationTokenRepository.invalidateAllActiveByUserId(user.getId(), now);

            String rawToken = generateVerificationToken();
            EmailVerificationTokenEntity tokenEntity = new EmailVerificationTokenEntity(
                    user.getId(),
                    TokenService.sha256Hex(rawToken),
                    now,
                    now.plusSeconds((long) ttlHours * SECONDS_PER_HOUR)
            );
            verificationTokenRepository.saveAndFlush(tokenEntity);
            return new IssuedVerificationContext(
                    user.getId(),
                    user.getStudentCode(),
                    user.getEmail(),
                    user.getDisplayName(),
                    rawToken
            );
        });

        if (issued == null) {
            return new ResendVerificationResult(true, ttlHours, effectiveMode, null, uniformMessage);
        }

        String verificationUrl = buildVerificationUrl(issued.rawToken());
        if (PasswordResetMailService.MODE_SMTP.equals(effectiveMode)) {
            mailExecutor.execute(() -> dispatchSmtpSafely(issued, verificationUrl, ttlHours, language));
            return new ResendVerificationResult(true, ttlHours, effectiveMode, null, uniformMessage);
        }

        PasswordResetMailService.DispatchResult dispatch = mailService.dispatchEmailVerificationLink(
                issued.email(),
                issued.displayName(),
                verificationUrl,
                issued.rawToken(),
                ttlHours,
                language
        );
        String previewToken = (!mailService.isProdProfileActive()
                && PasswordResetMailService.MODE_SANDBOX.equals(dispatch.deliveryMode()))
                ? dispatch.sandboxPreviewCode()
                : null;
        return new ResendVerificationResult(true, ttlHours, dispatch.deliveryMode(), previewToken, uniformMessage);
    }

    private void dispatchSmtpSafely(
            IssuedVerificationContext issued,
            String verificationUrl,
            long ttlHours,
            String language
    ) {
        try {
            mailService.dispatchEmailVerificationLink(
                    issued.email(),
                    issued.displayName(),
                    verificationUrl,
                    issued.rawToken(),
                    ttlHours,
                    language
            );
        } catch (RuntimeException ex) {
            log.warn("Async email verification SMTP delivery failed userId={} type={}",
                    issued.userId(), ex.getClass().getSimpleName());
            Instant now = Instant.now(clock);
            requiresNewTransaction.executeWithoutResult(
                    status -> verificationTokenRepository.invalidateAllActiveByUserId(issued.userId(), now)
            );
        }
    }

    private void dispatchAlreadyRegisteredSmtpSafely(
            String email,
            String displayName,
            String language
    ) {
        try {
            mailService.dispatchAlreadyRegisteredNotice(email, displayName, language);
        } catch (RuntimeException ex) {
            log.warn("Async already-registered notice SMTP delivery failed type={}",
                    ex.getClass().getSimpleName());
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
        if (!HustStudentCodeValidator.isValidFormat(resolved)) {
            throw new BadRequestException(
                    "Invalid HUST student code format.",
                    List.of(new FieldViolation(FIELD_STUDENT_CODE, "must match 8-digit HUST student code format"))
            );
        }
        return resolved;
    }

    private String normalizeAndValidateHustEmail(String rawEmail) {
        String trimmed = InputGuards.trimToNull(rawEmail);
        if (trimmed == null) {
            throw new BadRequestException(
                    "HUST school email is required.",
                    List.of(new FieldViolation(FIELD_EMAIL, "must not be blank"))
            );
        }
        String normalized = trimmed.toLowerCase(Locale.ROOT);
        if (normalized.length() > MAX_EMAIL_LENGTH) {
            throw new BadRequestException(
                    "Email must not exceed 160 characters.",
                    List.of(new FieldViolation(FIELD_EMAIL, "size must be between 1 and 160"))
            );
        }
        if (!securityProperties.isAllowedHustEmail(normalized)) {
            throw new BadRequestException(
                    CODE_INVALID_HUST_EMAIL_DOMAIN,
                    SLUG_INVALID_HUST_EMAIL_DOMAIN,
                    "Only allowed HUST student email domains are accepted.",
                    List.of(new FieldViolation(FIELD_EMAIL, "must use an allowed HUST student email domain"))
            );
        }
        return normalized;
    }

    private Optional<Long> resolveUniqueUserId(String identifier) {
        Optional<AppUserAccountView> byUsername = appUserRepository.findAccountByUsername(identifier);
        if (byUsername.isPresent()) {
            return Optional.of(byUsername.get().getId());
        }
        List<AppUserAccountView> byStudentCode = appUserRepository.findAccountsByStudentCode(identifier);
        if (byStudentCode.size() > 1) {
            return Optional.empty();
        }
        if (byStudentCode.size() == 1) {
            return Optional.of(byStudentCode.getFirst().getId());
        }
        List<AppUserAccountView> byEmail = appUserRepository.findAccountsByEmailLower(
                identifier.toLowerCase(Locale.ROOT)
        );
        if (byEmail.size() == 1) {
            return Optional.of(byEmail.getFirst().getId());
        }
        return Optional.empty();
    }

    private String buildVerificationUrl(String rawToken) {
        String base = securityProperties.effectivePublicUrl();
        String normalizedBase = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        return UriComponentsBuilder.fromUriString(normalizedBase + "/verify-email")
                .queryParam("token", rawToken)
                .build()
                .encode(StandardCharsets.UTF_8)
                .toUriString();
    }

    private static String generateVerificationToken() {
        byte[] bytes = new byte[TOKEN_BYTES];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String maskEmail(String email) {
        int atIdx = email.indexOf('@');
        if (atIdx <= 0) {
            return "***";
        }
        String local = email.substring(0, atIdx);
        String domain = email.substring(atIdx);
        int visiblePrefix = Math.min(2, local.length());
        return local.substring(0, visiblePrefix) + "***" + domain;
    }

    private static BadRequestException invalidVerificationTokenException() {
        return new BadRequestException(
                CODE_EMAIL_VERIFICATION_INVALID,
                SLUG_EMAIL_VERIFICATION_INVALID,
                "Email verification link is invalid or has expired.",
                List.of(new FieldViolation(FIELD_TOKEN, "is invalid or expired"))
        );
    }

    private static String localizedPendingMessage(String language) {
        String lang = language == null ? "" : language;
        return switch (lang) {
            case LANG_VI -> "Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.";
            case LANG_JA -> "新規アカウントの場合は、サインイン前に大学メールを確認して認証を完了してください。";
            default -> "If this is a new account, check your school email to verify it before signing in.";
        };
    }

    private static String localizedVerifiedMessage(String language) {
        String lang = language == null ? "" : language;
        return switch (lang) {
            case LANG_VI -> "Xác minh email thành công. Bạn có thể đăng nhập ngay bây giờ.";
            case LANG_JA -> "メールアドレスの認証が完了しました。今すぐサインインできます。";
            default -> "Email verified successfully. You can now sign in.";
        };
    }

    private static String localizedResentMessage(String language) {
        String lang = language == null ? "" : language;
        return switch (lang) {
            case LANG_VI -> "Nếu tài khoản chưa xác minh tồn tại, liên kết xác minh mới đã được gửi.";
            case LANG_JA -> "未認証のアカウントが存在する場合、新しい認証リンクを送信しました。";
            default -> "If an unverified account exists, a new verification link has been sent.";
        };
    }

    private enum RegistrationOutcomeType {
        NEW_OR_TAKEOVER,
        ALREADY_REGISTERED_NOTICE,
        ACTIVE_PENDING_NOOP
    }

    private record RegistrationOutcome(
            RegistrationOutcomeType type,
            IssuedVerificationContext issued
    ) {
        static RegistrationOutcome issued(IssuedVerificationContext issued) {
            return new RegistrationOutcome(RegistrationOutcomeType.NEW_OR_TAKEOVER, issued);
        }

        static RegistrationOutcome alreadyRegistered() {
            return new RegistrationOutcome(RegistrationOutcomeType.ALREADY_REGISTERED_NOTICE, null);
        }

        static RegistrationOutcome activePendingNoop() {
            return new RegistrationOutcome(RegistrationOutcomeType.ACTIVE_PENDING_NOOP, null);
        }
    }

    private record IssuedVerificationContext(
            long userId,
            String studentCode,
            String email,
            String displayName,
            String rawToken
    ) {
    }

    public record RegisterPendingResult(
            boolean pendingVerification,
            String studentCode,
            String emailMasked,
            String deliveryMode,
            String sandboxPreviewToken,
            int expiresInHours,
            String message
    ) {
    }

    public record VerifyEmailResult(boolean verified, String message) {
    }

    public record ResendVerificationResult(
            boolean accepted,
            int expiresInHours,
            String deliveryMode,
            String sandboxPreviewToken,
            String message
    ) {
    }
}
