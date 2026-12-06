package vn.edu.hust.powerlink.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.Executor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.exception.PasswordResetInvalidException;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.mail.PasswordResetMailService;

@Service
public class PasswordResetService {

    public static final int RESET_CODE_TTL_MINUTES = 15;
    public static final int MAX_ATTEMPTS = 5;

    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);
    private static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 8;
    private static final long SECONDS_PER_MINUTE = 60L;
    private static final String FIELD_IDENTIFIER = "identifier";
    private static final String FIELD_CODE = "code";
    private static final String FIELD_NEW_PASSWORD = "newPassword";
    private static final String LANG_VI = "vi";
    private static final String LANG_JA = "ja";
    private static final String MSG_INVALID_RESET_CODE = "Invalid or expired password reset code.";
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final AppUserRepository appUserRepository;
    private final StaffUserRepository staffUserRepository;
    private final PasswordResetTokenRepository passwordResetTokenRepository;
    private final UserRefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;
    private final PasswordResetMailService mailService;
    private final Clock clock;
    private final TransactionTemplate requiresNewTransaction;
    private final AuthRateLimiter authRateLimiter;
    private final Executor mailExecutor;

    public PasswordResetService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            UserRefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            PasswordResetMailService mailService,
            Clock clock,
            PlatformTransactionManager transactionManager
    ) {
        this(
                appUserRepository,
                staffUserRepository,
                passwordResetTokenRepository,
                refreshTokenRepository,
                passwordEncoder,
                tokenService,
                mailService,
                clock,
                transactionManager,
                AuthRateLimiter.disabled(),
                createVirtualThreadExecutor()
        );
    }

    @Autowired
    public PasswordResetService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            UserRefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            PasswordResetMailService mailService,
            Clock clock,
            PlatformTransactionManager transactionManager,
            AuthRateLimiter authRateLimiter
    ) {
        this(
                appUserRepository,
                staffUserRepository,
                passwordResetTokenRepository,
                refreshTokenRepository,
                passwordEncoder,
                tokenService,
                mailService,
                clock,
                transactionManager,
                authRateLimiter,
                createVirtualThreadExecutor()
        );
    }

    private static Executor createVirtualThreadExecutor() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("pwd-reset-");
        executor.setVirtualThreads(true);
        return executor;
    }

    PasswordResetService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            UserRefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            PasswordResetMailService mailService,
            Clock clock,
            PlatformTransactionManager transactionManager,
            AuthRateLimiter authRateLimiter,
            Executor mailExecutor
    ) {
        this.appUserRepository = appUserRepository;
        this.staffUserRepository = staffUserRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
        this.mailService = mailService;
        this.clock = clock;
        this.requiresNewTransaction = new TransactionTemplate(transactionManager);
        this.requiresNewTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.authRateLimiter = authRateLimiter;
        this.mailExecutor = mailExecutor;
    }

    public ForgotPasswordResult requestPasswordReset(String rawIdentifier, String language) {
        InputGuards.rejectNullBytes(FIELD_IDENTIFIER, rawIdentifier);
        String identifier = rawIdentifier == null ? "" : rawIdentifier.trim();
        String effectiveMode = mailService.effectiveMailMode();
        String uniformMessage = localizedForgotMessage(language);
        if (identifier.isEmpty()) {
            return new ForgotPasswordResult(true, RESET_CODE_TTL_MINUTES, effectiveMode, null, uniformMessage);
        }
        authRateLimiter.checkPasswordResetIdentifier(identifier);

        // Persist token in a short committed DB transaction BEFORE opening any outbound SMTP socket.
        IssuedResetContext issued = requiresNewTransaction.execute(status -> {
            Optional<Long> resolvedUserId = resolveUniqueUserId(identifier);
            if (resolvedUserId.isEmpty()) {
                return null;
            }
            AppUserEntity user = appUserRepository.findByIdForUpdate(resolvedUserId.get()).orElse(null);
            if (user == null || !user.isEnabled()) {
                return null;
            }
            if (PasswordResetMailService.MODE_SMTP.equals(effectiveMode)
                    && (user.getEmail() == null || user.getEmail().isBlank())) {
                return null;
            }
            Instant now = Instant.now(clock);
            passwordResetTokenRepository.invalidateAllActiveByUserId(user.getId(), now);

            String rawCode = generateResetCode();
            String tokenHash = TokenService.sha256Hex(rawCode);
            PasswordResetTokenEntity entity = new PasswordResetTokenEntity(
                    user.getId(),
                    tokenHash,
                    now,
                    now.plusSeconds(RESET_CODE_TTL_MINUTES * SECONDS_PER_MINUTE),
                    MAX_ATTEMPTS
            );
            passwordResetTokenRepository.saveAndFlush(entity);
            return new IssuedResetContext(
                    user.getId(),
                    user.getEmail(),
                    user.getDisplayName(),
                    user.getRole(),
                    rawCode
            );
        });

        if (issued == null) {
            return new ForgotPasswordResult(true, RESET_CODE_TTL_MINUTES, effectiveMode, null, uniformMessage);
        }

        if (PasswordResetMailService.MODE_SMTP.equals(effectiveMode)) {
            // Dispatch SMTP asynchronously on a Virtual Thread to eliminate timing and 503 enumeration oracles.
            mailExecutor.execute(() -> dispatchSmtpSafely(issued, language));
            return new ForgotPasswordResult(true, RESET_CODE_TTL_MINUTES, effectiveMode, null, uniformMessage);
        }

        PasswordResetMailService.DispatchResult dispatch = mailService.dispatchResetCode(
                issued.email(),
                issued.displayName(),
                issued.rawCode(),
                RESET_CODE_TTL_MINUTES,
                language
        );

        String previewCode = TokenService.ROLE_STUDENT.equalsIgnoreCase(issued.role())
                ? dispatch.sandboxPreviewCode()
                : null;

        return new ForgotPasswordResult(
                true,
                RESET_CODE_TTL_MINUTES,
                dispatch.deliveryMode(),
                previewCode,
                uniformMessage
        );
    }

    private void dispatchSmtpSafely(IssuedResetContext issued, String language) {
        try {
            mailService.dispatchResetCode(
                    issued.email(),
                    issued.displayName(),
                    issued.rawCode(),
                    RESET_CODE_TTL_MINUTES,
                    language
            );
        } catch (RuntimeException ex) {
            log.warn("Async password reset SMTP delivery failed userId={} type={}",
                    issued.userId(), ex.getClass().getSimpleName());
            invalidateIssuedTokensAfterFailure(issued.userId());
        }
    }

    public ResetPasswordResult resetPassword(
            String rawIdentifier,
            String rawCode,
            String newPassword,
            String language
    ) {
        InputGuards.rejectNullBytes(FIELD_IDENTIFIER, rawIdentifier);
        InputGuards.rejectNullBytes(FIELD_CODE, rawCode);
        InputGuards.rejectNullBytes(FIELD_NEW_PASSWORD, newPassword);
        InputGuards.rejectOversizedPasswordBytes(FIELD_NEW_PASSWORD, newPassword);

        String identifier = rawIdentifier == null ? "" : rawIdentifier.trim();
        String normalizedCode = rawCode == null ? "" : rawCode.trim().toUpperCase(Locale.ROOT);
        // Never trim newPassword so leading/trailing spaces entered by users remain intact.
        if (identifier.isEmpty() || normalizedCode.isEmpty() || newPassword == null || newPassword.isBlank()) {
            throw new PasswordResetInvalidException(MSG_INVALID_RESET_CODE);
        }
        authRateLimiter.checkPasswordResetIdentifier(identifier);

        // Return structured failure from REQUIRES_NEW so failed attempt increments commit instead of rolling back.
        ResetStepResult stepResult = requiresNewTransaction.execute(status -> {
            Optional<Long> resolvedUserId = resolveUniqueUserId(identifier);
            if (resolvedUserId.isEmpty()) {
                return ResetStepResult.failure();
            }
            AppUserEntity user = appUserRepository.findByIdForUpdate(resolvedUserId.get()).orElse(null);
            if (user == null || !user.isEnabled()) {
                return ResetStepResult.failure();
            }

            List<PasswordResetTokenEntity> activeTokens =
                    passwordResetTokenRepository.findActiveByUserIdForUpdate(user.getId());
            if (activeTokens.isEmpty()) {
                return ResetStepResult.failure();
            }
            PasswordResetTokenEntity token = activeTokens.getFirst();
            Instant now = Instant.now(clock);
            if (!token.getExpiresAt().isAfter(now) || token.getAttempts() >= token.getMaxAttempts()) {
                token.setUsedAt(now);
                passwordResetTokenRepository.saveAndFlush(token);
                return ResetStepResult.failure();
            }

            String submittedHash = TokenService.sha256Hex(normalizedCode);
            boolean matches = MessageDigest.isEqual(
                    submittedHash.getBytes(StandardCharsets.UTF_8),
                    token.getTokenHash().getBytes(StandardCharsets.UTF_8)
            );
            if (!matches) {
                int nextAttempts = token.getAttempts() + 1;
                token.setAttempts(nextAttempts);
                if (nextAttempts >= token.getMaxAttempts()) {
                    token.setUsedAt(now);
                }
                passwordResetTokenRepository.saveAndFlush(token);
                return ResetStepResult.failure();
            }

            token.setUsedAt(now);
            passwordResetTokenRepository.saveAndFlush(token);
            passwordResetTokenRepository.invalidateAllActiveByUserId(user.getId(), now);

            String encodedHash = passwordEncoder.encode(newPassword);
            user.setPasswordHash(encodedHash);
            user.setMustSetPassword(false);
            if (AppUserEntity.PROVIDER_GOOGLE.equals(user.getAuthProvider())) {
                user.setAuthProvider(AppUserEntity.PROVIDER_LOCAL_AND_GOOGLE);
            }
            user.setTokenVersion(user.getTokenVersion() + 1L);
            user.setUpdatedAt(now);
            appUserRepository.saveAndFlush(user);

            staffUserRepository.findByUsername(user.getUsername()).ifPresent(staffUser -> {
                staffUser.setPasswordHash(encodedHash);
                staffUserRepository.save(staffUser);
            });
            refreshTokenRepository.revokeAllActiveByUserId(user.getId(), now);
            return ResetStepResult.success(user.getUsername());
        });

        if (stepResult == null || !stepResult.succeeded()) {
            throw new PasswordResetInvalidException(MSG_INVALID_RESET_CODE);
        }

        tokenService.revokeAllForUser(stepResult.username());
        return new ResetPasswordResult(true, localizedResetMessage(language));
    }

    private void invalidateIssuedTokensAfterFailure(long userId) {
        Instant now = Instant.now(clock);
        requiresNewTransaction.executeWithoutResult(
                status -> passwordResetTokenRepository.invalidateAllActiveByUserId(userId, now)
        );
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

    private static String generateResetCode() {
        StringBuilder code = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            int idx = SECURE_RANDOM.nextInt(CODE_ALPHABET.length());
            code.append(CODE_ALPHABET.charAt(idx));
        }
        return code.toString();
    }

    private static String localizedForgotMessage(String language) {
        String lang = language == null ? "" : language;
        return switch (lang) {
            case LANG_VI -> "Nếu tài khoản tồn tại trong hệ thống, mã đặt lại mật khẩu đã được xử lý.";
            case LANG_JA -> "該当するアカウントが存在する場合、パスワード再設定コードが発行されました。";
            default -> "If a matching account exists, a password reset code has been issued.";
        };
    }

    private static String localizedResetMessage(String language) {
        String lang = language == null ? "" : language;
        return switch (lang) {
            case LANG_VI -> "Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.";
            case LANG_JA -> "パスワードを再設定しました。新しいパスワードで再ログインしてください。";
            default -> "Your password has been reset. Please sign in with your new password.";
        };
    }

    private record IssuedResetContext(long userId, String email, String displayName, String role, String rawCode) {
    }

    private record ResetStepResult(boolean succeeded, String username) {
        static ResetStepResult success(String username) {
            return new ResetStepResult(true, username);
        }

        static ResetStepResult failure() {
            return new ResetStepResult(false, null);
        }
    }

    public record ForgotPasswordResult(
            boolean accepted,
            int expiresInMinutes,
            String deliveryMode,
            String sandboxPreviewCode,
            String message
    ) {
    }

    public record ResetPasswordResult(boolean reset, String message) {
    }
}
