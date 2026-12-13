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
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;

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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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
    void blocksStudentSessionEndpointAndStudentSessionJwtEvenInDevWithDemoSeedEnabled()
            throws jakarta.servlet.ServletException, java.io.IOException {
        assertThatThrownBy(() -> AuthController.class.getDeclaredMethod(
                "createStudentSession",
                Class.forName("vn.edu.hust.powerlink.security.AuthController$StudentSessionRequest")
        )).isInstanceOf(ClassNotFoundException.class);
        assertThat(java.util.Arrays.stream(AuthController.class.getDeclaredMethods())
                .anyMatch(m -> "createStudentSession".equals(m.getName())))
                .isFalse();
        assertThat(java.util.Arrays.stream(TokenService.class.getDeclaredMethods())
                .anyMatch(m -> "issueStudentToken".equals(m.getName())))
                .isFalse();
        assertThat(java.util.Arrays.stream(StudentPrincipal.class.getRecordComponents())
                .anyMatch(c -> "demoStudentSession".equals(c.getName())))
                .isFalse();

        // Even when demoSeedAuthEnabled=true in non-prod, BearerAuthFilter must reject am="student_session".
        PowerlinkSecurityProperties enabledNonProd = new PowerlinkSecurityProperties(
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                "StrongAdmin#2026",
                true,
                true
        );
        TokenService tokenService = new TokenService(
                enabledNonProd,
                FIXED_CLOCK,
                tools.jackson.databind.json.JsonMapper.builder().build()
        );
        String studentSessionJwt = TestJwtHelper.forgeLegacyStudentSessionJwt(
                tokenService,
                FIXED_CLOCK,
                tools.jackson.databind.json.JsonMapper.builder().build(),
                "20235768"
        );
        BearerAuthFilter filter = new BearerAuthFilter(
                tokenService,
                mock(AppUserRepository.class),
                mock(StaffUserRepository.class),
                new vn.edu.hust.powerlink.common.exception.ProblemResponseWriter(
                        FIXED_CLOCK,
                        tools.jackson.databind.json.JsonMapper.builder().build()
                )
        );
        org.springframework.mock.web.MockHttpServletRequest req =
                new org.springframework.mock.web.MockHttpServletRequest("GET", "/api/v1/auth/me");
        req.addHeader("Authorization", BearerAuthFilter.BEARER_PREFIX + studentSessionJwt);
        org.springframework.mock.web.MockHttpServletResponse res =
                new org.springframework.mock.web.MockHttpServletResponse();
        filter.doFilter(req, res, new org.springframework.mock.web.MockFilterChain());
        assertThat(res.getStatus()).isEqualTo(401);
        assertThat(org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication())
                .isNull();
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                "StrongAdmin#2026",
                false,
                true
        );
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        AuthController controller = new AuthController(
                mock(TokenService.class),
                mock(AuthService.class),
                mock(AuthAvatarService.class),
                mock(EmailVerificationService.class),
                props,
                prodEnv,
                new vn.edu.hust.powerlink.common.exception.ProblemResponseWriter(
                        FIXED_CLOCK,
                        tools.jackson.databind.json.JsonMapper.builder().build()
                ),
                mock(RefreshTokenService.class)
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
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

    @Test
    void safeDefaultsAreDisabledAndBootstrapDoesNotOverwriteExistingBcryptHashes() {
        PowerlinkSecurityProperties defaults = new PowerlinkSecurityProperties("secret", 240L, 480L, "");
        assertThat(defaults.demoSeedAuthEnabled()).isFalse();

        PowerlinkMailProperties mailDefaults = new PowerlinkMailProperties(
                null, "", 587, "", "", null, true, false
        );
        assertThat(mailDefaults.effectiveMode()).isEqualTo("disabled");
        assertThat(mailDefaults.effectiveSmtpFrom()).isEqualTo("no-reply@hustpower.id.vn");

        PasswordEncoder encoder = new BCryptPasswordEncoder();
        String existingAdminHash = encoder.encode("OperatorCustomAdmin#999");
        String existingStaffHash = encoder.encode("OperatorCustomStaff#999");

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);

        AppUserEntity admin = new AppUserEntity(
                "admin_hust", existingAdminHash, TokenService.ROLE_ADMIN, "Admin", null, null, true, NOW, NOW
        );
        AppUserEntity staff = new AppUserEntity(
                "staff_d9", existingStaffHash, TokenService.ROLE_STAFF, "Staff D9", null, 1L, true, NOW, NOW
        );
        when(appUsers.findByUsername("admin_hust")).thenReturn(Optional.of(admin));
        when(appUsers.findByUsername("staff_d9")).thenReturn(Optional.of(staff));

        PowerlinkSecurityProperties bootstrapProps = new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                "EnvStaffPass#2026",
                "https://hustpower.id.vn",
                "https://hustpower.id.vn",
                "hust-power",
                15L,
                7L,
                "true",
                "Lax",
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                "EnvAdminPass#2026",
                false,
                true
        );

        StaffBootstrapInitializer initializer = new StaffBootstrapInitializer(
                bootstrapProps,
                staffUsers,
                appUsers,
                refreshTokens,
                encoder,
                new MockEnvironment(),
                FIXED_CLOCK
        );
        initializer.run(new DefaultApplicationArguments());

        assertThat(encoder.matches("OperatorCustomAdmin#999", admin.getPasswordHash())).isTrue();
        assertThat(encoder.matches("OperatorCustomStaff#999", staff.getPasswordHash())).isTrue();
    }

    @Test
    void ignoresLegacyExternalProviderPropertiesDuringConfigurationBinding() {
        String legacyPrefix = "powerlink.security." + "micro" + "soft-";
        new ApplicationContextRunner()
                .withUserConfiguration(SecurityPropsTestConfig.class)
                .withPropertyValues(
                        "powerlink.security.auth-secret=0123456789abcdef0123456789abcdef",
                        "powerlink.security.student-token-ttl-minutes=240",
                        "powerlink.security.staff-token-ttl-minutes=480",
                        "powerlink.security.staff-bootstrap-password=",
                        legacyPrefix + "mode=sandbox",
                        legacyPrefix + "tenant-id=legacy-tenant",
                        legacyPrefix + "client-id=legacy-client",
                        legacyPrefix + "client-secret=legacy-secret",
                        legacyPrefix + "redirect-uri=http://localhost:3000/callback"
                )
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    PowerlinkSecurityProperties props = context.getBean(PowerlinkSecurityProperties.class);
                    assertThat(props.authSecret()).isEqualTo("0123456789abcdef0123456789abcdef");
                    assertThat(props.effectiveJwtIssuer()).isEqualTo("hust-power");
                });
    }

    @Test
    void visionDefaultsToDisabledInProdYamlAndDefaultProperties() throws java.io.IOException {
        PowerlinkVisionProperties defaultProps = new PowerlinkVisionProperties();
        assertThat(defaultProps.enabled()).isFalse();
        assertThat(defaultProps.hasInternalSecret()).isFalse();

        org.springframework.core.io.ClassPathResource prodYaml =
                new org.springframework.core.io.ClassPathResource("application-prod.yml");
        org.springframework.boot.env.YamlPropertySourceLoader loader =
                new org.springframework.boot.env.YamlPropertySourceLoader();
        var sources = loader.load("prod", prodYaml);
        MockEnvironment env = new MockEnvironment();
        sources.forEach(ps -> env.getPropertySources().addLast(ps));
        assertThat(env.getProperty("powerlink.vision.enabled", Boolean.class)).isFalse();
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(PowerlinkSecurityProperties.class)
    static class SecurityPropsTestConfig {
    }
}
