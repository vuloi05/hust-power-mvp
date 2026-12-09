package vn.edu.hust.powerlink.config;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.security")
public record PowerlinkSecurityProperties(
        String authSecret,
        long studentTokenTtlMinutes,
        long staffTokenTtlMinutes,
        String staffBootstrapPassword,
        String publicUrl,
        String corsAllowedOrigins,
        String jwtIssuer,
        long jwtAccessTtlMinutes,
        long jwtRefreshTtlDays,
        String cookieSecure,
        String cookieSameSite,
        String allowedHustEmailDomains,
        long emailVerificationTtlHours,
        String adminBootstrapPassword,
        boolean demoSeedAuthEnabled,
        boolean registrationEnabled,
        String studentBootstrapPassword
) {

    public static final String DEFAULT_ALLOWED_EMAIL_DOMAINS = "sis.hust.edu.vn";
    public static final long DEFAULT_EMAIL_VERIFICATION_TTL_HOURS = 24L;

    @ConstructorBinding
    public PowerlinkSecurityProperties {
    }

    public PowerlinkSecurityProperties(
            String authSecret,
            long studentTokenTtlMinutes,
            long staffTokenTtlMinutes,
            String staffBootstrapPassword
    ) {
        this(
                authSecret,
                studentTokenTtlMinutes,
                staffTokenTtlMinutes,
                staffBootstrapPassword,
                "http://localhost:3000",
                "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
                "hust-power",
                15L,
                7L,
                "auto",
                "Lax",
                DEFAULT_ALLOWED_EMAIL_DOMAINS,
                DEFAULT_EMAIL_VERIFICATION_TTL_HOURS,
                "",
                false,
                true,
                ""
        );
    }

    public PowerlinkSecurityProperties(
            String authSecret,
            long studentTokenTtlMinutes,
            long staffTokenTtlMinutes,
            String staffBootstrapPassword,
            String publicUrl,
            String corsAllowedOrigins,
            String jwtIssuer,
            long jwtAccessTtlMinutes,
            long jwtRefreshTtlDays,
            String cookieSecure,
            String cookieSameSite,
            String allowedHustEmailDomains,
            long emailVerificationTtlHours,
            String adminBootstrapPassword,
            boolean demoSeedAuthEnabled,
            boolean registrationEnabled
    ) {
        this(
                authSecret,
                studentTokenTtlMinutes,
                staffTokenTtlMinutes,
                staffBootstrapPassword,
                publicUrl,
                corsAllowedOrigins,
                jwtIssuer,
                jwtAccessTtlMinutes,
                jwtRefreshTtlDays,
                cookieSecure,
                cookieSameSite,
                allowedHustEmailDomains,
                emailVerificationTtlHours,
                adminBootstrapPassword,
                demoSeedAuthEnabled,
                registrationEnabled,
                ""
        );
    }

    public long effectiveAccessTtlMinutes() {
        return jwtAccessTtlMinutes > 0L ? jwtAccessTtlMinutes : 15L;
    }

    public long effectiveRefreshTtlDays() {
        return jwtRefreshTtlDays > 0L ? jwtRefreshTtlDays : 7L;
    }

    public String effectiveJwtIssuer() {
        return (jwtIssuer == null || jwtIssuer.isBlank()) ? "hust-power" : jwtIssuer.trim();
    }

    public String effectivePublicUrl() {
        return (publicUrl == null || publicUrl.isBlank()) ? "http://localhost:3000" : publicUrl.trim();
    }

    public String effectiveCookieSameSite() {
        if (cookieSameSite == null || cookieSameSite.isBlank()) {
            return "Lax";
        }
        String trimmed = cookieSameSite.trim();
        if ("Strict".equalsIgnoreCase(trimmed)) {
            return "Strict";
        }
        if ("None".equalsIgnoreCase(trimmed)) {
            return "None";
        }
        return "Lax";
    }

    public List<String> effectiveAllowedHustEmailDomains() {
        if (allowedHustEmailDomains == null || allowedHustEmailDomains.isBlank()) {
            return List.of(DEFAULT_ALLOWED_EMAIL_DOMAINS);
        }
        List<String> parsed = Arrays.stream(allowedHustEmailDomains.split(","))
                .map(domain -> domain.trim().toLowerCase(Locale.ROOT))
                .filter(domain -> !domain.isEmpty())
                .distinct()
                .toList();
        return parsed.isEmpty() ? List.of(DEFAULT_ALLOWED_EMAIL_DOMAINS) : parsed;
    }

    public boolean isAllowedHustEmail(String email) {
        if (email == null || email.isBlank()) {
            return false;
        }
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        int atIdx = normalized.indexOf('@');
        if (atIdx <= 0 || atIdx != normalized.lastIndexOf('@') || atIdx >= normalized.length() - 1) {
            return false;
        }
        String domain = normalized.substring(atIdx + 1);
        return effectiveAllowedHustEmailDomains().contains(domain);
    }

    public long effectiveEmailVerificationTtlHours() {
        return emailVerificationTtlHours > 0L
                ? emailVerificationTtlHours
                : DEFAULT_EMAIL_VERIFICATION_TTL_HOURS;
    }
}
