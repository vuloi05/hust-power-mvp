package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

class StaffBootstrapInitializerTest {

    private static final Instant NOW = Instant.parse("2026-12-05T10:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Test
    void reenablesBootstrapDisabledAccountsWhenDemoAuthEnabledWhilePreservingAdminDisabledAccounts() {
        PowerlinkSecurityProperties disabledProps = props(false, "", "", "");
        PowerlinkSecurityProperties enabledProps = props(
                true,
                "StudentDemo#2026",
                "StaffDemo#2026",
                "AdminDemo#2026"
        );

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        AppUserEntity studentAuto = new AppUserEntity(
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
        AppUserEntity studentAdminDisabled = new AppUserEntity(
                "20225678",
                encoder.encode("ExistingPass#2026"),
                TokenService.ROLE_STUDENT,
                "Tran Quang Huy",
                "20225678",
                null,
                false,
                NOW,
                NOW
        );
        AppUserEntity staffAuto = new AppUserEntity(
                "staff_d9",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STAFF,
                "Staff D9",
                null,
                1L,
                true,
                NOW,
                NOW
        );
        AppUserEntity counterStaffApp = new AppUserEntity(
                "counter_staff",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STAFF,
                "Counter Staff D9",
                null,
                1L,
                true,
                NOW,
                NOW
        );
        StaffUserEntity counterStaffLegacy = new StaffUserEntity(
                "counter_staff",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STAFF,
                1L,
                true
        );

        when(appUsers.findByUsername("20235768")).thenReturn(Optional.of(studentAuto));
        when(appUsers.findByUsername("20225678")).thenReturn(Optional.of(studentAdminDisabled));
        when(appUsers.findByUsername("staff_d9")).thenReturn(Optional.of(staffAuto));
        when(appUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffApp));
        when(staffUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffLegacy));

        // 1st boot with .env.example defaults (demoSeedAuthEnabled=false, empty passwords).
        new StaffBootstrapInitializer(
                disabledProps, staffUsers, appUsers, refreshTokens, encoder, new MockEnvironment(), FIXED_CLOCK
        ).run(new DefaultApplicationArguments());

        assertThat(studentAuto.isEnabled()).isFalse();
        assertThat(staffAuto.isEnabled()).isFalse();
        assertThat(counterStaffApp.isEnabled()).isFalse();
        assertThat(counterStaffLegacy.isActive()).isFalse();
        assertThat(studentAdminDisabled.isEnabled()).isFalse();

        // 2nd boot after enabling demo auth and bootstrap passwords.
        new StaffBootstrapInitializer(
                enabledProps, staffUsers, appUsers, refreshTokens, encoder, new MockEnvironment(), FIXED_CLOCK
        ).run(new DefaultApplicationArguments());

        assertThat(studentAuto.isEnabled()).isTrue();
        assertThat(StaffBootstrapInitializer.matchesUsableHash(
                encoder, "StudentDemo#2026", studentAuto.getPasswordHash())).isTrue();
        assertThat(staffAuto.isEnabled()).isTrue();
        assertThat(StaffBootstrapInitializer.matchesUsableHash(
                encoder, "StaffDemo#2026", staffAuto.getPasswordHash())).isTrue();
        assertThat(counterStaffApp.isEnabled()).isTrue();
        assertThat(counterStaffLegacy.isActive()).isTrue();
        assertThat(StaffBootstrapInitializer.matchesUsableHash(
                encoder, "StaffDemo#2026", counterStaffLegacy.getPasswordHash())).isTrue();
        // Admin-disabled account MUST remain disabled.
        assertThat(studentAdminDisabled.isEnabled()).isFalse();
    }

    @Test
    void preservesAdminDisabledStaffAccountsOnRestartWhenDemoAuthEnabled() {
        PowerlinkSecurityProperties enabledProps = props(
                true,
                "StudentDemo#2026",
                "StaffDemo#2026",
                "AdminDemo#2026"
        );

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        AppUserEntity counterStaffDisabled = new AppUserEntity(
                "counter_staff",
                encoder.encode("ExistingStaff#2026"),
                TokenService.ROLE_STAFF,
                "Counter Staff D9",
                null,
                1L,
                false,
                NOW,
                NOW
        );
        StaffUserEntity counterStaffLegacy = new StaffUserEntity(
                "counter_staff",
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STAFF,
                1L,
                true
        );
        AppUserEntity staffD9Disabled = new AppUserEntity(
                "staff_d9",
                encoder.encode("ExistingD9#2026"),
                TokenService.ROLE_STAFF,
                "Staff D9",
                null,
                1L,
                false,
                NOW,
                NOW
        );

        when(appUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffDisabled));
        when(staffUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffLegacy));
        when(appUsers.findByUsername("staff_d9")).thenReturn(Optional.of(staffD9Disabled));

        new StaffBootstrapInitializer(
                enabledProps, staffUsers, appUsers, refreshTokens, encoder, new MockEnvironment(), FIXED_CLOCK
        ).run(new DefaultApplicationArguments());

        assertThat(counterStaffDisabled.isEnabled()).isFalse();
        assertThat(staffD9Disabled.isEnabled()).isFalse();
    }

    @Test
    void preservesAdminDisabledCounterStaffAppUserWhenLegacyStaffUserIsActiveAndBootstrapEnabled() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty("HUST_POWER_STAFF_PASSWORD", "StaffDemo#2026");
        PowerlinkSecurityProperties enabledProps = props(
                true,
                "StudentDemo#2026",
                "StaffDemo#2026",
                "AdminDemo#2026"
        );

        AppUserRepository appUsers = mock(AppUserRepository.class);
        StaffUserRepository staffUsers = mock(StaffUserRepository.class);
        UserRefreshTokenRepository refreshTokens = mock(UserRefreshTokenRepository.class);
        PasswordEncoder encoder = new BCryptPasswordEncoder();

        String existingHash = encoder.encode("ExistingStaff#2026");
        AppUserEntity counterStaffApp = new AppUserEntity(
                "counter_staff",
                existingHash,
                TokenService.ROLE_STAFF,
                "Counter Staff D9",
                null,
                1L,
                false,
                NOW,
                NOW
        );
        counterStaffApp.setBootstrapDisabled(false);

        StaffUserEntity counterStaffLegacy = new StaffUserEntity(
                "counter_staff",
                existingHash,
                TokenService.ROLE_STAFF,
                1L,
                true
        );
        counterStaffLegacy.setBootstrapDisabled(false);

        when(appUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffApp));
        when(staffUsers.findByUsername("counter_staff")).thenReturn(Optional.of(counterStaffLegacy));

        new StaffBootstrapInitializer(
                enabledProps, staffUsers, appUsers, refreshTokens, encoder, environment, FIXED_CLOCK
        ).run(new DefaultApplicationArguments());

        assertThat(counterStaffApp.isEnabled()).isFalse();
        assertThat(counterStaffApp.isBootstrapDisabled()).isFalse();
        assertThat(counterStaffLegacy.isActive()).isTrue();
    }

    private static PowerlinkSecurityProperties props(
            boolean demoSeedAuthEnabled,
            String studentPassword,
            String staffPassword,
            String adminPassword
    ) {
        return new PowerlinkSecurityProperties(
                "0123456789abcdef0123456789abcdef",
                240L,
                480L,
                staffPassword,
                "http://localhost:3000",
                "http://localhost:3000,http://127.0.0.1:3000",
                "hust-power",
                15L,
                7L,
                "false",
                "Lax",
                PowerlinkSecurityProperties.DEFAULT_ALLOWED_EMAIL_DOMAINS,
                PowerlinkSecurityProperties.DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                adminPassword,
                demoSeedAuthEnabled,
                true,
                studentPassword
        );
    }
}
