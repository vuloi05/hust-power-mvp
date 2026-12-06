package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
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
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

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
        AppUserAccountView googleUser = accountView(
                20L, "G_e1058b7180", encoded, "G_e1058b7180", email
        );

        when(appUserRepository.findAccountByUsername("MINH.NT249999@SIS.HUST.EDU.VN"))
                .thenReturn(Optional.empty());
        when(appUserRepository.findAccountsByStudentCode("MINH.NT249999@SIS.HUST.EDU.VN"))
                .thenReturn(List.of());
        when(appUserRepository.findAccountsByEmailLower(email)).thenReturn(List.of(googleUser));
        stubTokenPair(refreshTokenService, googleUser);

        AuthService.AuthSessionResult result = authService.login(
                "  MINH.NT249999@SIS.HUST.EDU.VN  ",
                rawSpacedPassword
        );
        assertThat(result.user().username()).isEqualTo("G_e1058b7180");
        assertThat(result.user().email()).isEqualTo(email);
        verify(appUserRepository).findAccountsByEmailLower(email);

        assertThatThrownBy(() -> authService.login(email, "SpacedPass@2026"))
                .isInstanceOf(InvalidCredentialsException.class);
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
        when(nullPrincipalAuth.getName()).thenReturn("G_e1058b7180");

        assertThatThrownBy(() -> authService.resolveAuthenticatedUser(nullPrincipalAuth))
                .isInstanceOf(InvalidCredentialsException.class);

        when(appUserRepository.findByUsernameForUpdate("G_e1058b7180")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> authService.setupPassword(nullPrincipalAuth, "NewPass@2026"))
                .isInstanceOf(UnauthorizedStaffException.class);
        verify(appUserRepository).findByUsernameForUpdate("G_e1058b7180");
    }

    private static AuthService createAuthService(
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PasswordEncoder passwordEncoder,
            RefreshTokenService refreshTokenService
    ) {
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(TEST_SECRET, 240, 480, "");
        TokenService tokenService = mock(TokenService.class);
        GoogleOAuthService googleOAuthService = mock(GoogleOAuthService.class);
        return new AuthService(
                appUserRepository,
                staffUserRepository,
                passwordEncoder,
                tokenService,
                refreshTokenService,
                googleOAuthService,
                props,
                FIXED_CLOCK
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
        return new StubAppUserAccountView(id, username, passwordHash, studentCode, email);
    }

    private record StubAppUserAccountView(
            Long id,
            String username,
            String passwordHash,
            String studentCode,
            String email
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
        public boolean isEnabled() {
            return true;
        }
    }
}
