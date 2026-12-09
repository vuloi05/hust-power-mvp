package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.Environment;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.lending.StudentLendingEventBroker;
import vn.edu.hust.powerlink.mail.PasswordResetMailService;

class AuthServiceTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-02T10:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);
    private static final String TEST_SECRET = "0123456789abcdef0123456789abcdef";

    @Test
    void loginPrefersUsernameOverStudentCodeAndEmail() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        String encoded = passwordEncoder.encode("PriorityPass@2026");
        AppUserAccountView usernameMatch = accountView(
                10L, "shared_id", encoded, "20231111", "u1@sis.hust.edu.vn"
        );
        AppUserAccountView studentCodeMatch = accountView(
                11L, "other_user", encoded, "shared_id", "u2@sis.hust.edu.vn"
        );
        AppUserAccountView emailMatch = accountView(
                12L, "third_user", encoded, "20232222", "shared_id"
        );

        when(appUserRepository.findAccountByUsername("shared_id")).thenReturn(Optional.of(usernameMatch));
        when(appUserRepository.findAccountsByStudentCode("shared_id")).thenReturn(List.of(studentCodeMatch));
        when(appUserRepository.findAccountsByEmailLower("shared_id")).thenReturn(List.of(emailMatch));
        stubTokenPair(refreshTokenService, usernameMatch);

        AuthService.AuthSessionResult byUsername = authService.login("shared_id", "PriorityPass@2026");
        assertThat(byUsername.user().username()).isEqualTo("shared_id");
        verify(appUserRepository, never()).findAccountsByStudentCode("shared_id");
        verify(appUserRepository, never()).findAccountsByEmailLower("shared_id");

        when(appUserRepository.findAccountByUsername("code_or_email")).thenReturn(Optional.empty());
        AppUserAccountView codePriority = accountView(
                13L, "code_owner", encoded, "code_or_email", "code@sis.hust.edu.vn"
        );
        AppUserAccountView emailFallback = accountView(
                14L, "email_owner", encoded, "20233333", "code_or_email"
        );
        when(appUserRepository.findAccountsByStudentCode("code_or_email")).thenReturn(List.of(codePriority));
        when(appUserRepository.findAccountsByEmailLower("code_or_email")).thenReturn(List.of(emailFallback));
        stubTokenPair(refreshTokenService, codePriority);

        AuthService.AuthSessionResult byCode = authService.login("code_or_email", "PriorityPass@2026");
        assertThat(byCode.user().username()).isEqualTo("code_owner");
        verify(appUserRepository, never()).findAccountsByEmailLower("code_or_email");
    }

    @Test
    void loginResolvesTrimmedCaseInsensitiveEmailAndPreservesPasswordWhitespace() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        String rawSpacedPassword = " SpacedPass@2026 ";
        String encoded = passwordEncoder.encode(rawSpacedPassword);
        String email = "minh.nt249999@sis.hust.edu.vn";
        AppUserAccountView localUser = accountView(
                20L, "20249999", encoded, "20249999", email
        );

        when(appUserRepository.findAccountByUsername("MINH.NT249999@SIS.HUST.EDU.VN"))
                .thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("MINH.NT249999@SIS.HUST.EDU.VN"))
                .thenReturn(List.of());
        when(appUserRepository.findAccountsByEmailLower(email)).thenReturn(List.of(localUser));
        stubTokenPair(refreshTokenService, localUser);

        AuthService.AuthSessionResult result = authService.login(
                "  MINH.NT249999@SIS.HUST.EDU.VN  ",
                rawSpacedPassword
        );
        assertThat(result.user().username()).isEqualTo("20249999");
        assertThat(result.user().email()).isEqualTo(email);
        verify(appUserRepository).findAccountsByEmailLower(email);

        assertThatThrownBy(() -> authService.login(email, "SpacedPass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    void loginRejectsUnverifiedStudentWithEmailNotVerifiedException() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        String encoded = passwordEncoder.encode("VerifyFirst@2026");
        AppUserAccountView unverified = new StubAppUserAccountView(
                25L, "20249900", encoded, "20249900", "20249900@sis.hust.edu.vn", false, null
        );
        when(appUserRepository.findAccountByUsername("20249900")).thenReturn(Optional.of(unverified));

        assertThatThrownBy(() -> authService.login("20249900", "VerifyFirst@2026"))
                .isInstanceOf(EmailNotVerifiedException.class);
        verifyNoInteractions(refreshTokenService);
    }

    @Test
    void loginRejectsBlankIdentifierAndAmbiguousStudentCodeOrEmail() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        assertThatThrownBy(() -> authService.login("   ", "SomePass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);
        verify(appUserRepository, never()).findAccountByUsername(any());

        String encoded = passwordEncoder.encode("SomePass@2026");
        AppUserAccountView dupA = accountView(30L, "user_a", encoded, "20240001", "dup@sis.hust.edu.vn");
        AppUserAccountView dupB = accountView(31L, "user_b", encoded, "20240001", "dup@sis.hust.edu.vn");

        when(appUserRepository.findAccountByUsername("20240001")).thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("20240001")).thenReturn(List.of(dupA, dupB));
        assertThatThrownBy(() -> authService.login("20240001", "SomePass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);

        when(appUserRepository.findAccountByUsername("dup@sis.hust.edu.vn")).thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("dup@sis.hust.edu.vn")).thenReturn(List.of());
        when(appUserRepository.findAccountsByEmailLower("dup@sis.hust.edu.vn")).thenReturn(List.of(dupA, dupB));
        assertThatThrownBy(() -> authService.login("DUP@SIS.HUST.EDU.VN", "SomePass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    void loginRejectsBootstrapPendingHashWithoutCallingPasswordEncoder() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = mock(PasswordEncoder.class);
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        AppUserAccountView pendingUser = accountView(
                40L,
                "20235768",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                "20235768",
                "anh@sis.hust.edu.vn"
        );
        when(appUserRepository.findAccountByUsername("20235768")).thenReturn(Optional.of(pendingUser));

        assertThatThrownBy(() -> authService.login("20235768", "AnyPass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);
        verifyNoInteractions(passwordEncoder);
    }

    @Test
    void validatesLoginRequestUsernameMaxLength() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            Validator validator = factory.getValidator();
            assertThat(validator.validate(new AuthController.LoginRequest("a".repeat(254), "ValidPass@2026")))
                    .isEmpty();
            Set<ConstraintViolation<AuthController.LoginRequest>> oversized = validator.validate(
                    new AuthController.LoginRequest("a".repeat(255), "ValidPass@2026")
            );
            assertThat(oversized).hasSize(1);
            assertThat(oversized.iterator().next().getPropertyPath().toString()).isEqualTo("username");
        }
    }

    @Test
    void resolveAuthenticatedUserAndSetupPasswordHandleNullPrincipalWithoutNpe() {
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        StaffUserRepository staffUserRepository = mock(StaffUserRepository.class);
        PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
        AuthService authService = createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService
        );

        Authentication nullPrincipalAuth = mock(Authentication.class);
        when(nullPrincipalAuth.isAuthenticated()).thenReturn(true);
        when(nullPrincipalAuth.getPrincipal()).thenReturn(null);
        when(nullPrincipalAuth.getName()).thenReturn("20249998");

        assertThatThrownBy(() -> authService.resolveAuthenticatedUser(nullPrincipalAuth))
                .isInstanceOf(InvalidCredentialsException.class);

        when(appUserRepository.findByUsernameForUpdate("20249998")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> authService.setupPassword(nullPrincipalAuth, "NewPass@2026"))
                .isInstanceOf(UnauthorizedStaffException.class);
        verify(appUserRepository).findByUsernameForUpdate("20249998");
    }

    @Test
    void getProvidersRespectsProdQuickLoginGuardrailAndSetupPasswordKeepsLocalProvider() {
        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokens = mock(RefreshTokenService.class);
        TokenService tokens = mock(TokenService.class);
        UserRefreshTokenRepository refreshRepo = mock(UserRefreshTokenRepository.class);
        CloudinaryAvatarService avatarService = mock(CloudinaryAvatarService.class);
        when(avatarService.isConfigured()).thenReturn(true);

        PowerlinkSecurityProperties demoEnabledProps = new PowerlinkSecurityProperties(
                TEST_SECRET,
                240L,
                480L,
                "",
                "http://localhost:3000",
                "http://localhost:3000",
                "hust-power",
                15L,
                7L,
                "auto",
                "Lax",
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                "",
                true,
                true
        );

        MockEnvironment devEnv = new MockEnvironment();
        AuthService devService = createAuthService(
                appUsers, staffUsers, encoder, refreshTokens, tokens, refreshRepo, demoEnabledProps, devEnv,
                avatarService
        );
        AuthService.AuthProvidersView devProviders = devService.getProviders();
        assertThat(devProviders.registrationEnabled()).isTrue();
        assertThat(devProviders.demoQuickLoginEnabled()).isTrue();
        assertThat(devProviders.avatarUploadEnabled()).isTrue();
        assertThat(devProviders.allowedEmailDomains()).containsExactly("sis.hust.edu.vn");

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        AuthService prodService = createAuthService(
                appUsers, staffUsers, encoder, refreshTokens, tokens, refreshRepo, demoEnabledProps, prodEnv,
                avatarService
        );
        assertThat(prodService.getProviders().demoQuickLoginEnabled()).isFalse();

        AppUserEntity pendingLocalUser = new AppUserEntity(
                "20249997",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Pending Setup Student",
                "20249997",
                null,
                true,
                FIXED_NOW.minusSeconds(600),
                FIXED_NOW.minusSeconds(600)
        );
        ReflectionTestUtils.setField(pendingLocalUser, "id", 97L);
        pendingLocalUser.setEmail("pending.249997@sis.hust.edu.vn");
        pendingLocalUser.setEmailVerified(true);
        pendingLocalUser.setMustSetPassword(true);

        AppUserAccountView updatedView = new StubAppUserAccountView(
                97L, "20249997", "encoded", "20249997", "pending.249997@sis.hust.edu.vn", true, null
        );
        when(appUsers.findByUsernameForUpdate("20249997")).thenReturn(Optional.of(pendingLocalUser));
        when(appUsers.saveAndFlush(pendingLocalUser)).thenReturn(pendingLocalUser);
        when(appUsers.findAccountById(97L)).thenReturn(Optional.of(updatedView));
        stubTokenPair(refreshTokens, updatedView);

        Authentication auth = mock(Authentication.class);
        when(auth.isAuthenticated()).thenReturn(true);
        when(auth.getPrincipal()).thenReturn(new StudentPrincipal("20249997"));

        AuthService.AuthSessionResult setupResult = devService.setupPassword(auth, "SetupLocal#2026");

        assertThat(pendingLocalUser.isMustSetPassword()).isFalse();
        assertThat(pendingLocalUser.getAuthProvider()).isEqualTo(AppUserEntity.PROVIDER_LOCAL);
        assertThat(pendingLocalUser.getTokenVersion()).isEqualTo(2L);
        assertThat(encoder.matches("SetupLocal#2026", pendingLocalUser.getPasswordHash())).isTrue();
        assertThat(setupResult.user().authProvider()).isEqualTo(AppUserEntity.PROVIDER_LOCAL);
        verify(refreshTokens).revokeAllForUserId(97L);
        verify(tokens).revokeAllForUser("20249997");
    }

    @Test
    void hasUsableRefreshTokenChecksValidityWithoutRotatingOrLocking() {
        UserRefreshTokenRepository refreshRepo = mock(UserRefreshTokenRepository.class);
        AppUserRepository appUsers = mock(AppUserRepository.class);
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(TEST_SECRET, 240, 480, "");
        TokenService realTokenService = new TokenService(props, FIXED_CLOCK, JsonMapper.builder().build());
        RefreshTokenService service = new RefreshTokenService(
                refreshRepo,
                appUsers,
                realTokenService,
                FIXED_CLOCK,
                mock(PlatformTransactionManager.class)
        );

        assertThat(service.hasUsableRefreshToken(null)).isFalse();
        assertThat(service.hasUsableRefreshToken("   ")).isFalse();
        assertThat(service.hasUsableRefreshToken("not.a.jwt")).isFalse();

        AppUserAccountView student = accountView(77L, "20235768", "hash", "20235768", "anh@sis.hust.edu.vn");
        TokenService.IssuedToken refresh = realTokenService.issueRefreshToken(student);
        String tokenHash = TokenService.sha256Hex(refresh.token());

        // Missing DB row -> false.
        when(refreshRepo.findByTokenHash(tokenHash)).thenReturn(Optional.empty());
        assertThat(service.hasUsableRefreshToken(refresh.token())).isFalse();

        // Revoked DB row -> false.
        UserRefreshTokenEntity revoked = new UserRefreshTokenEntity(
                77L, refresh.jti(), "fam-1", tokenHash, FIXED_NOW, FIXED_NOW.plusSeconds(86400)
        );
        revoked.setRevokedAt(FIXED_NOW);
        when(refreshRepo.findByTokenHash(tokenHash)).thenReturn(Optional.of(revoked));
        assertThat(service.hasUsableRefreshToken(refresh.token())).isFalse();

        // Already rotated DB row -> false.
        UserRefreshTokenEntity rotated = new UserRefreshTokenEntity(
                77L, refresh.jti(), "fam-1", tokenHash, FIXED_NOW, FIXED_NOW.plusSeconds(86400)
        );
        rotated.setReplacedByJti("next-jti");
        when(refreshRepo.findByTokenHash(tokenHash)).thenReturn(Optional.of(rotated));
        assertThat(service.hasUsableRefreshToken(refresh.token())).isFalse();

        // Active DB row + enabled matching account -> true, zero locks or writes.
        UserRefreshTokenEntity active = new UserRefreshTokenEntity(
                77L, refresh.jti(), "fam-1", tokenHash, FIXED_NOW, FIXED_NOW.plusSeconds(86400)
        );
        when(refreshRepo.findByTokenHash(tokenHash)).thenReturn(Optional.of(active));
        when(appUsers.findAccountById(77L)).thenReturn(Optional.of(student));
        assertThat(service.hasUsableRefreshToken(refresh.token())).isTrue();

        verify(refreshRepo, never()).findByTokenHashForUpdate(any());
        verify(refreshRepo, never()).save(any());
    }

    @Test
    void logoutChangePasswordAndSetupPasswordDisconnectStudentSseEmitters() {
        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();
        RefreshTokenService refreshTokens = mock(RefreshTokenService.class);
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(TEST_SECRET, 240, 480, "");
        TokenService realTokenService = new TokenService(props, FIXED_CLOCK, JsonMapper.builder().build());
        UserRefreshTokenRepository refreshRepo = mock(UserRefreshTokenRepository.class);
        StudentLendingEventBroker eventBroker = mock(StudentLendingEventBroker.class);
        AuthService authService = createAuthService(
                appUsers,
                staffUsers,
                encoder,
                refreshTokens,
                realTokenService,
                refreshRepo,
                props,
                new MockEnvironment(),
                mock(CloudinaryAvatarService.class),
                eventBroker
        );

        AppUserAccountView studentAccount = accountView(
                88L, "20248888", encoder.encode("OldPass@2026"), "20248888", "s88@sis.hust.edu.vn"
        );
        TokenService.IssuedToken accessToken = realTokenService.issueAccessToken(studentAccount);
        TokenService.IssuedToken refreshToken = realTokenService.issueRefreshToken(studentAccount);

        authService.logout(List.of(accessToken.token()), refreshToken.token());
        verify(eventBroker).disconnectStudent("20248888");

        AppUserEntity studentEntity = new AppUserEntity(
                "20248888",
                encoder.encode("OldPass@2026"),
                TokenService.ROLE_STUDENT,
                "Student 88",
                "20248888",
                null,
                true,
                FIXED_NOW.minusSeconds(600),
                FIXED_NOW.minusSeconds(600)
        );
        ReflectionTestUtils.setField(studentEntity, "id", 88L);
        studentEntity.setEmail("s88@sis.hust.edu.vn");
        studentEntity.setEmailVerified(true);
        when(appUsers.findByUsernameForUpdate("20248888")).thenReturn(Optional.of(studentEntity));
        when(appUsers.saveAndFlush(studentEntity)).thenReturn(studentEntity);
        when(appUsers.findAccountById(88L)).thenReturn(Optional.of(studentAccount));
        stubTokenPair(refreshTokens, studentAccount);

        Authentication auth = mock(Authentication.class);
        when(auth.isAuthenticated()).thenReturn(true);
        when(auth.getPrincipal()).thenReturn(new StudentPrincipal("20248888"));

        authService.changePassword(auth, "OldPass@2026", "NewStrong#2026", "en");
        verify(eventBroker, times(2)).disconnectStudent("20248888");

        studentEntity.setPasswordHash(StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH);
        studentEntity.setMustSetPassword(true);
        authService.setupPassword(auth, "SetupStrong#2026");
        verify(eventBroker, times(3)).disconnectStudent("20248888");
    }

    private static AuthService createAuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            RefreshTokenService refreshTokenService
    ) {
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(TEST_SECRET, 240, 480, "");
        return createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService,
                mock(TokenService.class),
                mock(UserRefreshTokenRepository.class),
                props,
                new MockEnvironment(),
                mock(CloudinaryAvatarService.class)
        );
    }

    private static AuthService createAuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            RefreshTokenService refreshTokenService,
            TokenService tokenService,
            UserRefreshTokenRepository refreshTokenRepository,
            PowerlinkSecurityProperties props,
            Environment environment,
            CloudinaryAvatarService cloudinaryAvatarService
    ) {
        return createAuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                refreshTokenService,
                tokenService,
                refreshTokenRepository,
                props,
                environment,
                cloudinaryAvatarService,
                mock(StudentLendingEventBroker.class)
        );
    }

    private static AuthService createAuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            RefreshTokenService refreshTokenService,
            TokenService tokenService,
            UserRefreshTokenRepository refreshTokenRepository,
            PowerlinkSecurityProperties props,
            Environment environment,
            CloudinaryAvatarService cloudinaryAvatarService,
            StudentLendingEventBroker studentLendingEventBroker
    ) {
        return new AuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                tokenService,
                refreshTokenService,
                props,
                environment,
                FIXED_CLOCK,
                AuthRateLimiter.disabled(),
                refreshTokenRepository,
                mock(PasswordResetTokenRepository.class),
                mock(PasswordResetMailService.class),
                cloudinaryAvatarService,
                studentLendingEventBroker
        );
    }

    private static void stubTokenPair(RefreshTokenService refreshTokenService, AppUserAccountView account) {
        TokenService.IssuedToken access = new TokenService.IssuedToken(
                "h.p.s",
                FIXED_NOW.plusSeconds(900),
                "jti-access"
        );
        TokenService.IssuedToken refresh = new TokenService.IssuedToken(
                "h.p.r",
                FIXED_NOW.plusSeconds(86400),
                "jti-refresh"
        );
        when(refreshTokenService.issueTokenPair(account))
                .thenReturn(new RefreshTokenService.TokenPair(access, refresh));
    }

    private static AppUserAccountView accountView(
            Long id,
            String username,
            String passwordHash,
            String studentCode,
            String email
    ) {
        return new StubAppUserAccountView(id, username, passwordHash, studentCode, email, true, null);
    }

    private record StubAppUserAccountView(
            Long id,
            String username,
            String passwordHash,
            String studentCode,
            String email,
            boolean emailVerified,
            String avatarUrl
    ) implements AppUserAccountView {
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
            return passwordHash;
        }

        @Override
        public String getRole() {
            return TokenService.ROLE_STUDENT;
        }

        @Override
        public String getDisplayName() {
            return "Test Student";
        }

        @Override
        public String getStudentCode() {
            return studentCode;
        }

        @Override
        public String getEmail() {
            return email;
        }

        @Override
        public boolean isEmailVerified() {
            return emailVerified;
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
            return avatarUrl;
        }

        @Override
        public boolean isEnabled() {
            return true;
        }
    }
}
