package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

class ProdSecurityGuardrailsTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Test
    void rejectsProdStartupIfDefaultAdminPasswordUnchangedWithoutEnvOverride() {
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "",
                false,
                true
        );

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();
        AppUserEntity defaultAdmin = new AppUserEntity(
                "admin_hust",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_ADMIN,
                "Hust Power Admin",
                null,
                null,
                true,
                NOW,
                NOW
        );
        when(appUsers.findByUsername("admin_hust")).thenReturn(Optional.of(defaultAdmin));

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        StaffBootstrapInitializer initializer = new StaffBootstrapInitializer(
                props,
                staffUsers,
                appUsers,
                refreshTokens,
                encoder,
                prodEnv,
                FIXED_CLOCK
        );

        assertThatThrownBy(() -> initializer.run(new DefaultApplicationArguments()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("HUST_POWER_ADMIN_PASSWORD");
    }

    @Test
    void appliesAdminAndStaffPasswordsAndDisablesDemoSeedsWhenDisabled() {
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                false,
                true
        );

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        AppUserEntity defaultAdmin = new AppUserEntity(
                "admin_hust",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_ADMIN,
                "Hust Power Admin",
                null,
                null,
                true,
                NOW,
                NOW
        );
        AppUserEntity demoStudent = new AppUserEntity(
                "20235768",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Nguyen Minh Anh",
                "20235768",
                null,
                true,
                NOW,
                NOW
        );
        when(appUsers.findByUsername("admin_hust")).thenReturn(Optional.of(defaultAdmin));
        when(appUsers.findByUsername("20235768")).thenReturn(Optional.of(demoStudent));

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        StaffBootstrapInitializer initializer = new StaffBootstrapInitializer(
                props,
                staffUsers,
                appUsers,
                refreshTokens,
                encoder,
                prodEnv,
                FIXED_CLOCK
        );
        initializer.run(new DefaultApplicationArguments());

        assertThat(encoder.matches("StrongAdmin#2026", defaultAdmin.getPasswordHash())).isTrue();
        assertThat(defaultAdmin.getTokenVersion()).isEqualTo(2L);
        assertThat(demoStudent.isEnabled()).isFalse();
        assertThat(demoStudent.getTokenVersion()).isEqualTo(2L);
    }

    @Test
    void blocksStudentSessionEndpointInProdProfileAndWhenDemoSeedAuthDisabled() {
        PowerlinkSecurityProperties enabledProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                true,
                true
        );
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        GoogleOAuthService prodGoogleService = mock(GoogleOAuthService.class);
        when(prodGoogleService.isProdProfileActive()).thenReturn(true);
        AuthService prodAuthService = new AuthService(
                mock(AppUserRepository.class),
                mock(StaffUserRepository.class),
                new BCryptPasswordEncoder(),
                mock(TokenService.class),
                mock(RefreshTokenService.class),
                prodGoogleService,
                enabledProps,
                FIXED_CLOCK
        );
        AuthController prodController = new AuthController(
                mock(TokenService.class),
                prodAuthService,
                prodGoogleService,
                enabledProps,
                prodEnv
        );
        assertThatThrownBy(() -> prodController.createStudentSession(
                new AuthController.StudentSessionRequest("20235768")
        )).isInstanceOf(ForbiddenScopeException.class);

        PowerlinkSecurityProperties disabledProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "http://localhost:3000",
                "http://localhost:3000",
                "hust-power",
                15L,
                7L,
                "false",
                "Lax",
                "disabled",
                "",
                "",
                "http://localhost:3000/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                false,
                true
        );
        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        GoogleOAuthService devGoogleService = mock(GoogleOAuthService.class);
        when(devGoogleService.isProdProfileActive()).thenReturn(false);
        AuthService devDisabledAuthService = new AuthService(
                mock(AppUserRepository.class),
                mock(StaffUserRepository.class),
                new BCryptPasswordEncoder(),
                mock(TokenService.class),
                mock(RefreshTokenService.class),
                devGoogleService,
                disabledProps,
                FIXED_CLOCK
        );
        AuthController devDisabledController = new AuthController(
                mock(TokenService.class),
                devDisabledAuthService,
                devGoogleService,
                disabledProps,
                devEnv
        );
        assertThatThrownBy(() -> devDisabledController.createStudentSession(
                new AuthController.StudentSessionRequest("20235768")
        )).isInstanceOf(ForbiddenScopeException.class);
    }

    @Test
    void rejectsProdStartupIfDemoSeedAuthEnabledOrCookieSecureFalse() {
        PowerlinkSecurityProperties demoEnabledProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                true,
                true
        );
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        StaffBootstrapInitializer demoEnabledInitializer = new StaffBootstrapInitializer(
                demoEnabledProps,
                mock(StaffUserRepository.class),
                mock(AppUserRepository.class),
                mock(UserRefreshTokenRepository.class),
                new BCryptPasswordEncoder(),
                prodEnv,
                FIXED_CLOCK
        );
        assertThatThrownBy(() -> demoEnabledInitializer.run(new DefaultApplicationArguments()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("HUST_POWER_DEMO_SEED_AUTH_ENABLED");

        PowerlinkSecurityProperties insecureCookieProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "false",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                false,
                true
        );
        StaffBootstrapInitializer insecureCookieInitializer = new StaffBootstrapInitializer(
                insecureCookieProps,
                mock(StaffUserRepository.class),
                mock(AppUserRepository.class),
                mock(UserRefreshTokenRepository.class),
                new BCryptPasswordEncoder(),
                prodEnv,
                FIXED_CLOCK
        );
        assertThatThrownBy(() -> insecureCookieInitializer.run(new DefaultApplicationArguments()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("HUST_POWER_COOKIE_SECURE");
    }

    @Test
    void forcesCookieSecureTrueInProdProfileEvenOnPlainHttpRequest() {
        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "StrongStaff#2026",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "auto",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                false,
                true
        );
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        AuthController controller = new AuthController(
                mock(TokenService.class),
                mock(AuthService.class),
                mock(GoogleOAuthService.class),
                props,
                prodEnv
        );
        MockHttpServletRequest plainHttpRequest = new MockHttpServletRequest("POST", "/api/v1/auth/logout");
        plainHttpRequest.setSecure(false);

        var response = controller.logout(null, plainHttpRequest);
        assertThat(response.getHeaders().get("Set-Cookie"))
                .isNotEmpty()
                .allSatisfy(cookieHeader -> assertThat(cookieHeader).contains("Secure"));
    }

    @Test
    void hydratesPendingStudentPasswordOnlyWhenDemoSeedAuthEnabled() {
        PowerlinkSecurityProperties enabledProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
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
                "sandbox",
                "",
                "",
                "http://localhost:3000/api/v1/auth/google/callback",
                "",
                true,
                true,
                "LocalStudent#2026"
        );
        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();
        AppUserEntity pendingStudent = new AppUserEntity(
                "20235768",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Nguyen Minh Anh",
                "20235768",
                null,
                true,
                NOW,
                NOW
        );
        when(appUsers.findByUsername("20235768")).thenReturn(Optional.of(pendingStudent));

        StaffBootstrapInitializer enabledInitializer = new StaffBootstrapInitializer(
                enabledProps,
                staffUsers,
                appUsers,
                refreshTokens,
                encoder,
                new MockEnvironment(),
                FIXED_CLOCK
        );
        enabledInitializer.run(new DefaultApplicationArguments());

        assertThat(StaffBootstrapInitializer.matchesUsableHash(
                encoder, "LocalStudent#2026", pendingStudent.getPasswordHash())).isTrue();
        assertThat(pendingStudent.getTokenVersion()).isEqualTo(2L);

        PowerlinkSecurityProperties disabledProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "",
                "https://hustpower.example.com",
                "https://hustpower.example.com",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                "disabled",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "StrongAdmin#2026",
                false,
                true,
                "LocalStudent#2026"
        );
        AppUserEntity lockedStudent = new AppUserEntity(
                "20235768",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Nguyen Minh Anh",
                "20235768",
                null,
                true,
                NOW,
                NOW
        );
        when(appUsers.findByUsername("20235768")).thenReturn(Optional.of(lockedStudent));

        StaffBootstrapInitializer disabledInitializer = new StaffBootstrapInitializer(
                disabledProps,
                staffUsers,
                appUsers,
                refreshTokens,
                encoder,
                new MockEnvironment(),
                FIXED_CLOCK
        );
        disabledInitializer.run(new DefaultApplicationArguments());

        assertThat(lockedStudent.isEnabled()).isFalse();
        assertThat(lockedStudent.getPasswordHash()).isEqualTo(StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH);
        assertThat(StaffBootstrapInitializer.matchesUsableHash(
                encoder, "LocalStudent#2026", lockedStudent.getPasswordHash())).isFalse();
    }
}
