package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.PasswordResetInvalidException;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.mail.MailDeliveryException;
import vn.edu.hust.powerlink.mail.MailSender;
import vn.edu.hust.powerlink.mail.PasswordResetMailService;

class PasswordResetServiceTest {

    private static final Instant T0 = Instant.parse("2026-12-03T02:00:00Z");

    private AppUserRepository appUserRepository;
    private StaffUserRepository staffUserRepository;
    private PasswordResetTokenRepository tokenRepository;
    private UserRefreshTokenRepository refreshTokenRepository;
    private PasswordEncoder passwordEncoder;
    private TokenService tokenService;
    private MailSender mailSender;
    private MutableClock clock;
    private RecordingTransactionManager txManager;

    @BeforeEach
    void setUp() {
        appUserRepository = mock(AppUserRepository.class);
        staffUserRepository = mock(StaffUserRepository.class);
        tokenRepository = mock(PasswordResetTokenRepository.class);
        refreshTokenRepository = mock(UserRefreshTokenRepository.class);
        passwordEncoder = new BCryptPasswordEncoder();
        clock = new MutableClock(T0);
        PowerlinkSecurityProperties securityProps =
                new PowerlinkSecurityProperties("test-secret-01234567890123456789", 240L, 480L, "");
        tokenService = new TokenService(securityProps, clock, JsonMapper.builder().build());
        mailSender = mock(MailSender.class);
        txManager = new RecordingTransactionManager();
    }

    @Test
    void requestPasswordResetReturnsUniform200ForMissingDisabledAmbiguousAndMissingEmail() {
        PasswordResetService service = buildService("sandbox", "", false);

        // Missing user
        when(appUserRepository.findAccountByUsername("unknown")).thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("unknown")).thenReturn(List.of());
        when(appUserRepository.findAccountsByEmailLower("unknown")).thenReturn(List.of());
        PasswordResetService.ForgotPasswordResult missingRes = service.requestPasswordReset("unknown", "en");
        assertThat(missingRes.accepted()).isTrue();
        assertThat(missingRes.sandboxPreviewCode()).isNull();

        // Disabled user
        AppUserEntity disabledUser = studentEntity(1L, "20235768", "anh@sis.hust.edu.vn", false);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(1L, "20235768")));
        when(appUserRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(disabledUser));
        PasswordResetService.ForgotPasswordResult disabledRes = service.requestPasswordReset("20235768", "en");
        assertThat(disabledRes.accepted()).isTrue();
        assertThat(disabledRes.sandboxPreviewCode()).isNull();
        assertThat(disabledRes.message()).isEqualTo(missingRes.message());

        // Ambiguous email
        when(appUserRepository.findAccountByUsername("dup@sis.hust.edu.vn")).thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("dup@sis.hust.edu.vn")).thenReturn(List.of());
        when(appUserRepository.findAccountsByEmailLower("dup@sis.hust.edu.vn"))
                .thenReturn(List.of(accountView(2L, "u1"), accountView(3L, "u2")));
        PasswordResetService.ForgotPasswordResult dupRes = service.requestPasswordReset("dup@sis.hust.edu.vn", "en");
        assertThat(dupRes.accepted()).isTrue();
        assertThat(dupRes.sandboxPreviewCode()).isNull();

        verify(tokenRepository, never()).saveAndFlush(any());

        // SMTP mode with user lacking email
        PasswordResetService smtpService = buildService("smtp", "smtp.hust.edu.vn", false);
        AppUserEntity noEmailUser = studentEntity(4L, "20235769", null, true);
        when(appUserRepository.findAccountByUsername("20235769")).thenReturn(Optional.of(accountView(4L, "20235769")));
        when(appUserRepository.findByIdForUpdate(4L)).thenReturn(Optional.of(noEmailUser));
        PasswordResetService.ForgotPasswordResult noEmailRes = smtpService.requestPasswordReset("20235769", "vi");
        assertThat(noEmailRes.accepted()).isTrue();
        assertThat(noEmailRes.sandboxPreviewCode()).isNull();
        verify(mailSender, never()).send(any());
    }

    @Test
    void requestPasswordResetInvalidatesIssuedTokenWhenSmtpDeliveryFails() {
        PasswordResetService smtpService = buildService("smtp", "smtp.hust.edu.vn", false);
        AppUserEntity user = studentEntity(10L, "20235768", "anh@sis.hust.edu.vn", true);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(10L, "20235768")));
        when(appUserRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(user));
        doThrow(new MailDeliveryException("SMTP down")).when(mailSender).send(any());

        // Endpoint returns uniform 200 immediately while async dispatch invalidates token on SMTP failure.
        PasswordResetService.ForgotPasswordResult result = smtpService.requestPasswordReset("20235768", "en");
        assertThat(result.accepted()).isTrue();
        assertThat(result.sandboxPreviewCode()).isNull();

        assertThat(txManager.commitCount.get()).isEqualTo(2);
        assertThat(txManager.rollbackCount.get()).isZero();
        verify(tokenRepository).saveAndFlush(any());
        verify(tokenRepository, times(2)).invalidateAllActiveByUserId(eq(10L), any(Instant.class));
    }

    @Test
    void resetPasswordEnforcesDeterministicClockExpiryAtExact15Minutes() {
        PasswordResetService service = buildService("sandbox", "", false);
        AppUserEntity user = studentEntity(1L, "20235768", "anh@sis.hust.edu.vn", true);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(1L, "20235768")));
        when(appUserRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(user));

        String rawCode = "ABCD2345";
        PasswordResetTokenEntity token = new PasswordResetTokenEntity(
                1L,
                TokenService.sha256Hex(rawCode),
                T0,
                T0.plusSeconds(15L * 60L),
                PasswordResetService.MAX_ATTEMPTS
        );
        when(tokenRepository.findActiveByUserIdForUpdate(1L)).thenReturn(List.of(token));

        // At exact T0 + 15m00s, !expiresAt.isAfter(now) is true -> expired!
        clock.setInstant(T0.plusSeconds(15L * 60L));
        assertThatThrownBy(() -> service.resetPassword("20235768", rawCode, "StrongPass@2026", "en"))
                .isInstanceOf(PasswordResetInvalidException.class);
        assertThat(token.getUsedAt()).isEqualTo(T0.plusSeconds(15L * 60L));
        assertThat(txManager.commitCount.get()).isEqualTo(1);
        assertThat(txManager.rollbackCount.get()).isZero();

        // At T0 + 14m59s with fresh token -> succeeds!
        PasswordResetTokenEntity freshToken = new PasswordResetTokenEntity(
                1L,
                TokenService.sha256Hex(rawCode),
                T0,
                T0.plusSeconds(15L * 60L),
                PasswordResetService.MAX_ATTEMPTS
        );
        when(tokenRepository.findActiveByUserIdForUpdate(1L)).thenReturn(List.of(freshToken));
        clock.setInstant(T0.plusSeconds(15L * 60L - 1L));

        PasswordResetService.ResetPasswordResult res =
                service.resetPassword(" 20235768 ", "  abcd2345 ", "  KeepSpaces@2026  ", "vi");

        assertThat(res.reset()).isTrue();
        assertThat(passwordEncoder.matches("  KeepSpaces@2026  ", user.getPasswordHash())).isTrue();
        assertThat(passwordEncoder.matches("KeepSpaces@2026", user.getPasswordHash())).isFalse();
    }

    @Test
    void resetPasswordPersistsAttemptsViaRequiresNewAndLocksAfterMaxAttempts() {
        PasswordResetService service = buildService("sandbox", "", false);
        AppUserEntity user = studentEntity(1L, "20235768", "anh@sis.hust.edu.vn", true);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(1L, "20235768")));
        when(appUserRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(user));

        PasswordResetTokenEntity token = new PasswordResetTokenEntity(
                1L,
                TokenService.sha256Hex("VALID999"),
                T0,
                T0.plusSeconds(900L),
                PasswordResetService.MAX_ATTEMPTS
        );
        when(tokenRepository.findActiveByUserIdForUpdate(1L)).thenReturn(List.of(token));

        for (int i = 1; i <= 4; i++) {
            assertThatThrownBy(() -> service.resetPassword("20235768", "WRONG111", "NewPass@2026", "en"))
                    .isInstanceOf(PasswordResetInvalidException.class);
            assertThat(token.getAttempts()).isEqualTo(i);
            assertThat(token.getUsedAt()).isNull();
        }
        assertThat(txManager.commitCount.get()).isEqualTo(4);
        assertThat(txManager.rollbackCount.get()).isZero();

        // 5th wrong attempt locks token (usedAt set) and commits.
        assertThatThrownBy(() -> service.resetPassword("20235768", "WRONG222", "NewPass@2026", "en"))
                .isInstanceOf(PasswordResetInvalidException.class);
        assertThat(token.getAttempts()).isEqualTo(5);
        assertThat(token.getUsedAt()).isEqualTo(T0);
        assertThat(txManager.commitCount.get()).isEqualTo(5);

        // 6th attempt even with valid code is rejected (no active token left).
        when(tokenRepository.findActiveByUserIdForUpdate(1L)).thenReturn(List.of());
        assertThatThrownBy(() -> service.resetPassword("20235768", "VALID999", "NewPass@2026", "en"))
                .isInstanceOf(PasswordResetInvalidException.class);
    }

    @Test
    void resetPasswordForBootstrapPendingLocalUserClearsMustSetPasswordAndRevokesSessions() {
        PasswordResetService service = buildService("sandbox", "", false);
        AppUserEntity pendingUser = spyWithId(new AppUserEntity(
                "20249599",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Pending Local Student",
                "20249599",
                null,
                true,
                T0,
                T0
        ), 42L);
        pendingUser.setAuthProvider(AppUserEntity.PROVIDER_LOCAL);
        pendingUser.setEmailVerified(true);
        pendingUser.setEmailVerifiedAt(T0);
        pendingUser.setMustSetPassword(true);
        pendingUser.setTokenVersion(3L);

        when(appUserRepository.findAccountByUsername("20249599"))
                .thenReturn(Optional.of(accountView(42L, "20249599")));
        when(appUserRepository.findByIdForUpdate(42L)).thenReturn(Optional.of(pendingUser));
        PasswordResetTokenEntity token = new PasswordResetTokenEntity(
                42L, TokenService.sha256Hex("CODE1234"), T0, T0.plusSeconds(900L), 5
        );
        when(tokenRepository.findActiveByUserIdForUpdate(42L)).thenReturn(List.of(token));

        TokenService.IssuedToken oldToken = tokenService.issueAccessToken(
                new TestAccountView(42L, "20249599", TokenService.ROLE_STUDENT, null, 3L)
        );
        assertThat(tokenService.verify(oldToken.token())).isPresent();

        service.resetPassword("20249599", "CODE1234", "StrongPass@2026", "en");

        assertThat(pendingUser.isMustSetPassword()).isFalse();
        assertThat(pendingUser.getAuthProvider()).isEqualTo(AppUserEntity.PROVIDER_LOCAL);
        assertThat(pendingUser.getTokenVersion()).isEqualTo(4L);
        assertThat(passwordEncoder.matches("StrongPass@2026", pendingUser.getPasswordHash())).isTrue();
        verify(refreshTokenRepository).revokeAllActiveByUserId(eq(42L), any(Instant.class));
        assertThat(tokenService.verify(oldToken.token())).isEmpty();

        assertThatThrownBy(() -> service.requestPasswordReset("2023\0", "en"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> service.resetPassword("20235768", "ABC\0DEF1", "StrongPass@2026", "en"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> service.resetPassword("20235768", "ABCDEF12", "Strong\0Pass26", "en"))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void prodProfileSuppressesSandboxPreviewCodeInRequestPasswordReset() {
        PasswordResetService prodService = buildService("sandbox", "", true);
        AppUserEntity user = studentEntity(1L, "20235768", "anh@sis.hust.edu.vn", true);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(1L, "20235768")));
        when(appUserRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(user));

        PasswordResetService.ForgotPasswordResult result = prodService.requestPasswordReset("20235768", "en");
        assertThat(result.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_DISABLED);
        assertThat(result.sandboxPreviewCode()).isNull();
        verify(mailSender, never()).send(any());
    }

    @Test
    void nonStudentRolesNeverReceiveSandboxPreviewCodeEvenInSandboxMode() {
        PasswordResetService sandboxService = buildService("sandbox", "", false);
        AppUserEntity staff = spyWithId(new AppUserEntity(
                "staff_d9", "$2a$10$hash", TokenService.ROLE_STAFF, "Staff D9", null, 1L, true, T0, T0
        ), 2L);
        staff.setEmail("staff.d9@hustpower.id.vn");
        when(appUserRepository.findAccountByUsername("staff_d9"))
                .thenReturn(Optional.of(accountViewWithRole(2L, "staff_d9", TokenService.ROLE_STAFF, 1L)));
        when(appUserRepository.findByIdForUpdate(2L)).thenReturn(Optional.of(staff));

        PasswordResetService.ForgotPasswordResult staffRes =
                sandboxService.requestPasswordReset("staff_d9", "en");
        assertThat(staffRes.accepted()).isTrue();
        assertThat(staffRes.sandboxPreviewCode()).isNull();

        AppUserEntity admin = spyWithId(new AppUserEntity(
                "admin_hust", "$2a$10$hash", TokenService.ROLE_ADMIN, "Admin", null, null, true, T0, T0
        ), 3L);
        admin.setEmail("admin@hustpower.id.vn");
        when(appUserRepository.findAccountByUsername("admin_hust"))
                .thenReturn(Optional.of(accountViewWithRole(3L, "admin_hust", TokenService.ROLE_ADMIN, null)));
        when(appUserRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(admin));

        PasswordResetService.ForgotPasswordResult adminRes =
                sandboxService.requestPasswordReset("admin_hust", "en");
        assertThat(adminRes.accepted()).isTrue();
        assertThat(adminRes.sandboxPreviewCode()).isNull();

        PasswordResetService disabledService = buildService("disabled", "", false);
        AppUserEntity student = studentEntity(1L, "20235768", "anh@sis.hust.edu.vn", true);
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(accountView(1L, "20235768")));
        when(appUserRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(student));
        PasswordResetService.ForgotPasswordResult disabledStudentRes =
                disabledService.requestPasswordReset("20235768", "en");
        assertThat(disabledStudentRes.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_DISABLED);
        assertThat(disabledStudentRes.sandboxPreviewCode()).isNull();
    }

    private PasswordResetService buildService(String mode, String host, boolean prodActive) {
        PowerlinkMailProperties mailProps = new PowerlinkMailProperties(
                mode, host, 587, "", "", "no-reply@hustpower.id.vn", true, false
        );
        MockEnvironment env = new MockEnvironment();
        if (prodActive) {
            env.setActiveProfiles("prod");
        }
        PasswordResetMailService mailService = new PasswordResetMailService(mailProps, mailSender, env);
        return new PasswordResetService(
                appUserRepository,
                staffUserRepository,
                tokenRepository,
                refreshTokenRepository,
                passwordEncoder,
                tokenService,
                mailService,
                clock,
                txManager,
                AuthRateLimiter.disabled(),
                command -> command.run()
        );
    }

    private static AppUserEntity studentEntity(long id, String username, String email, boolean enabled) {
        AppUserEntity entity = spyWithId(new AppUserEntity(
                username, "$2a$10$hash", TokenService.ROLE_STUDENT, "Student", username, null, enabled, T0, T0
        ), id);
        entity.setEmail(email);
        entity.setEmailVerified(true);
        entity.setEmailVerifiedAt(T0);
        return entity;
    }

    private static AppUserEntity spyWithId(AppUserEntity rawEntity, long id) {
        AppUserEntity entity = spy(rawEntity);
        doReturn(id).when(entity).getId();
        return entity;
    }

    private static AppUserAccountView accountView(long id, String username) {
        return new TestAccountView(id, username, TokenService.ROLE_STUDENT, null);
    }

    private static AppUserAccountView accountViewWithRole(
            long id,
            String username,
            String role,
            Long counterId
    ) {
        return new TestAccountView(id, username, role, counterId);
    }

    private static final class TestAccountView implements AppUserAccountView {

        private final long id;
        private final String username;
        private final String role;
        private final Long counterId;
        private final long tokenVersion;

        private TestAccountView(long id, String username, String role, Long counterId) {
            this(id, username, role, counterId, 1L);
        }

        private TestAccountView(long id, String username, String role, Long counterId, long tokenVersion) {
            this.id = id;
            this.username = username;
            this.role = role;
            this.counterId = counterId;
            this.tokenVersion = tokenVersion;
        }

        @Override
        public Long getId() {
            return id;
        }

        @Override
        public String getUsername() {
            return username;
        }

        @Override
        public String getPasswordHash() {
            return "$2a$10$hash";
        }

        @Override
        public String getRole() {
            return role;
        }

        @Override
        public String getDisplayName() {
            return "User";
        }

        @Override
        public String getStudentCode() {
            return TokenService.ROLE_STUDENT.equals(role) ? username : null;
        }

        @Override
        public String getEmail() {
            return username + "@sis.hust.edu.vn";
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
            return tokenVersion;
        }

        @Override
        public Long getAssignedCounterId() {
            return counterId;
        }

        @Override
        public String getCounterCode() {
            return counterId == null ? null : "D9-T1";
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

    private static final class MutableClock extends Clock {

        private Instant current;

        private MutableClock(Instant initial) {
            this.current = initial;
        }

        private void setInstant(Instant instant) {
            this.current = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }
    }

    private static final class RecordingTransactionManager implements PlatformTransactionManager {

        private final AtomicInteger commitCount = new AtomicInteger();
        private final AtomicInteger rollbackCount = new AtomicInteger();

        @Override
        public TransactionStatus getTransaction(TransactionDefinition definition) {
            return new SimpleTransactionStatus();
        }

        @Override
        public void commit(TransactionStatus status) {
            commitCount.incrementAndGet();
        }

        @Override
        public void rollback(TransactionStatus status) {
            rollbackCount.incrementAndGet();
        }
    }
}
