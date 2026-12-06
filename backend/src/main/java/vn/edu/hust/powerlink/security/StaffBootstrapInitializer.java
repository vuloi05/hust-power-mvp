package vn.edu.hust.powerlink.security;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@Component
public class StaffBootstrapInitializer implements ApplicationRunner {

    public static final String BOOTSTRAP_PENDING_HASH = "!BOOTSTRAP_PENDING!";

    private static final String PROD_PROFILE = "prod";
    private static final int MIN_BCRYPT_HASH_LENGTH = 59;
    private static final String DEMO_STAFF_USERNAME = "counter_staff";
    private static final String ADMIN_USERNAME = "admin_hust";
    private static final List<String> SEEDED_STAFF_USERNAMES = List.of(
            "counter_staff",
            "staff_d9",
            "staff_tc",
            "staff_d4",
            "staff_tqb3",
            "staff_tqb4"
    );
    private static final List<String> SEEDED_STUDENT_USERNAMES = List.of(
            "20235768",
            "20225678",
            "20219999",
            "20235769",
            "20215432",
            "20245123"
    );

    private final PowerlinkSecurityProperties properties;
    private final StaffUserRepository staffUserRepository;
    private final AppUserRepository appUserRepository;
    private final UserRefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final Environment environment;
    private final Clock clock;

    public StaffBootstrapInitializer(
            PowerlinkSecurityProperties properties,
            StaffUserRepository staffUserRepository,
            AppUserRepository appUserRepository,
            UserRefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            Environment environment,
            Clock clock
    ) {
        this.properties = properties;
        this.staffUserRepository = staffUserRepository;
        this.appUserRepository = appUserRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.environment = environment;
        this.clock = clock;
    }

    public static boolean matchesUsableHash(
            PasswordEncoder encoder,
            String rawPassword,
            String encodedHash
    ) {
        if (encodedHash == null || encodedHash.isBlank() || BOOTSTRAP_PENDING_HASH.equals(encodedHash)) {
            return false;
        }
        return encoder.matches(rawPassword, encodedHash);
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        Instant now = Instant.now(clock);
        applyStudentBootstrapPassword(now);
        applyStaffBootstrapPassword(now);
        applyAdminBootstrapPassword(now);
        enforceProdAndDemoSeedGuardrails(now);
    }

    private void applyStudentBootstrapPassword(Instant now) {
        if (!properties.demoSeedAuthEnabled()) {
            return;
        }
        String studentPassword = properties.studentBootstrapPassword();
        if (studentPassword == null || studentPassword.isBlank()) {
            return;
        }
        String encodedHash = passwordEncoder.encode(studentPassword);
        for (String studentUsername : SEEDED_STUDENT_USERNAMES) {
            appUserRepository.findByUsername(studentUsername).ifPresent(student -> {
                boolean changed = false;
                if (needsPasswordInitialization(student.getPasswordHash())) {
                    student.setPasswordHash(encodedHash);
                    student.setTokenVersion(student.getTokenVersion() + 1L);
                    changed = true;
                    if (student.getId() != null) {
                        refreshTokenRepository.revokeAllActiveByUserId(student.getId(), now);
                    }
                }
                if (student.isBootstrapDisabled()) {
                    if (!student.isEnabled()) {
                        student.setEnabled(true);
                    }
                    student.setBootstrapDisabled(false);
                    changed = true;
                }
                if (changed) {
                    student.setUpdatedAt(now);
                    appUserRepository.save(student);
                }
            });
        }
    }

    private void applyStaffBootstrapPassword(Instant now) {
        String configuredPassword = properties.staffBootstrapPassword();
        if (configuredPassword == null || configuredPassword.isBlank()) {
            return;
        }
        String encodedHash = passwordEncoder.encode(configuredPassword);
        staffUserRepository.findByUsername(DEMO_STAFF_USERNAME).ifPresent(user -> {
            boolean changed = false;
            if (needsPasswordInitialization(user.getPasswordHash())) {
                user.setPasswordHash(encodedHash);
                changed = true;
            }
            if (user.isBootstrapDisabled()) {
                if (!user.isActive()) {
                    user.setActive(true);
                }
                user.setBootstrapDisabled(false);
                changed = true;
            }
            if (changed) {
                staffUserRepository.save(user);
            }
        });
        for (String staffUsername : SEEDED_STAFF_USERNAMES) {
            appUserRepository.findByUsername(staffUsername).ifPresent(appUser -> {
                boolean changed = false;
                if (needsPasswordInitialization(appUser.getPasswordHash())) {
                    appUser.setPasswordHash(encodedHash);
                    appUser.setTokenVersion(appUser.getTokenVersion() + 1L);
                    changed = true;
                    if (appUser.getId() != null) {
                        refreshTokenRepository.revokeAllActiveByUserId(appUser.getId(), now);
                    }
                }
                if (appUser.isBootstrapDisabled()) {
                    if (!appUser.isEnabled()) {
                        appUser.setEnabled(true);
                    }
                    appUser.setBootstrapDisabled(false);
                    changed = true;
                }
                if (changed) {
                    appUser.setUpdatedAt(now);
                    appUserRepository.save(appUser);
                }
            });
        }
    }

    private void applyAdminBootstrapPassword(Instant now) {
        String adminPassword = properties.adminBootstrapPassword();
        if (adminPassword == null || adminPassword.isBlank()) {
            return;
        }
        appUserRepository.findByUsername(ADMIN_USERNAME).ifPresent(admin -> {
            boolean changed = false;
            if (needsPasswordInitialization(admin.getPasswordHash())) {
                admin.setPasswordHash(passwordEncoder.encode(adminPassword));
                admin.setTokenVersion(admin.getTokenVersion() + 1L);
                changed = true;
                if (admin.getId() != null) {
                    refreshTokenRepository.revokeAllActiveByUserId(admin.getId(), now);
                }
            }
            if (admin.isBootstrapDisabled()) {
                if (!admin.isEnabled()) {
                    admin.setEnabled(true);
                }
                admin.setBootstrapDisabled(false);
                changed = true;
            }
            if (changed) {
                admin.setUpdatedAt(now);
                appUserRepository.save(admin);
            }
        });
    }

    static boolean isUsableBcryptHash(String currentHash) {
        if (currentHash == null || currentHash.isBlank() || BOOTSTRAP_PENDING_HASH.equals(currentHash)) {
            return false;
        }
        return currentHash.length() >= MIN_BCRYPT_HASH_LENGTH
                && (currentHash.startsWith("$2a$")
                || currentHash.startsWith("$2b$")
                || currentHash.startsWith("$2y$"));
    }

    private boolean needsPasswordInitialization(String currentHash) {
        return !isUsableBcryptHash(currentHash);
    }

    private void enforceProdAndDemoSeedGuardrails(Instant now) {
        boolean isProd = environment != null && environment.matchesProfiles(PROD_PROFILE);
        if (isProd) {
            if (properties.demoSeedAuthEnabled()) {
                throw new IllegalStateException(
                        "HUST_POWER_DEMO_SEED_AUTH_ENABLED must be false when prod profile is active."
                );
            }
            if (properties.cookieSecure() != null && "false".equalsIgnoreCase(properties.cookieSecure().trim())) {
                throw new IllegalStateException(
                        "HUST_POWER_COOKIE_SECURE must be true when prod profile is active."
                );
            }
            appUserRepository.findByUsername(ADMIN_USERNAME).ifPresent(admin -> {
                boolean hasConfiguredAdminPw = properties.adminBootstrapPassword() != null
                        && !properties.adminBootstrapPassword().isBlank();
                String adminHash = admin.getPasswordHash();
                boolean pending = !isUsableBcryptHash(adminHash);
                if (admin.isEnabled() && !hasConfiguredAdminPw && pending) {
                    throw new IllegalStateException(
                            "HUST_POWER_ADMIN_PASSWORD must be configured in prod "
                                    + "when admin_hust password is pending bootstrap."
                    );
                }
            });
        }

        if (!properties.demoSeedAuthEnabled()) {
            for (String studentUsername : SEEDED_STUDENT_USERNAMES) {
                appUserRepository.findByUsername(studentUsername).ifPresent(student -> {
                    if (student.isEnabled() && BOOTSTRAP_PENDING_HASH.equals(student.getPasswordHash())) {
                        student.setEnabled(false);
                        student.setBootstrapDisabled(true);
                        student.setTokenVersion(student.getTokenVersion() + 1L);
                        student.setUpdatedAt(now);
                        appUserRepository.save(student);
                        if (student.getId() != null) {
                            refreshTokenRepository.revokeAllActiveByUserId(student.getId(), now);
                        }
                    }
                });
            }
            boolean hasConfiguredStaffPw = properties.staffBootstrapPassword() != null
                    && !properties.staffBootstrapPassword().isBlank();
            if (!hasConfiguredStaffPw) {
                staffUserRepository.findByUsername(DEMO_STAFF_USERNAME).ifPresent(staff -> {
                    if (staff.isActive() && BOOTSTRAP_PENDING_HASH.equals(staff.getPasswordHash())) {
                        staff.setActive(false);
                        staff.setBootstrapDisabled(true);
                        staffUserRepository.save(staff);
                    }
                });
                for (String staffUsername : SEEDED_STAFF_USERNAMES) {
                    appUserRepository.findByUsername(staffUsername).ifPresent(staff -> {
                        if (staff.isEnabled() && BOOTSTRAP_PENDING_HASH.equals(staff.getPasswordHash())) {
                            staff.setEnabled(false);
                            staff.setBootstrapDisabled(true);
                            staff.setTokenVersion(staff.getTokenVersion() + 1L);
                            staff.setUpdatedAt(now);
                            appUserRepository.save(staff);
                            if (staff.getId() != null) {
                                refreshTokenRepository.revokeAllActiveByUserId(staff.getId(), now);
                            }
                        }
                    });
                }
            }
        }
    }
}
