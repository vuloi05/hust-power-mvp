package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.rate-limit")
public record PowerlinkRateLimitProperties(
        boolean enabled,
        long authCapacity,
        long authRefillTokens,
        long authRefillSeconds,
        long writeCapacity,
        long writeRefillTokens,
        long writeRefillSeconds,
        long readCapacity,
        long readRefillTokens,
        long readRefillSeconds,
        long ipWriteCapacity,
        long ipWriteRefillTokens,
        long ipWriteRefillSeconds,
        long staffWriteCapacity,
        long staffWriteRefillTokens,
        long staffWriteRefillSeconds,
        long staffLoginCapacity,
        long staffLoginRefillTokens,
        long staffLoginRefillSeconds,
        long passwordResetCapacity,
        long passwordResetRefillTokens,
        long passwordResetRefillSeconds,
        long staffLookupCapacity,
        long staffLookupRefillTokens,
        long staffLookupRefillSeconds,
        long changePasswordCapacity,
        long changePasswordRefillTokens,
        long changePasswordRefillSeconds,
        long emailVerificationCapacity,
        long emailVerificationRefillTokens,
        long emailVerificationRefillSeconds,
        long visionInternalCapacity,
        long visionInternalRefillTokens,
        long visionInternalRefillSeconds
) {

    private static final long DEFAULT_STAFF_LOOKUP_CAPACITY = 20L;
    private static final long DEFAULT_STAFF_LOOKUP_REFILL_TOKENS = 20L;
    private static final long DEFAULT_STAFF_LOOKUP_REFILL_SECONDS = 60L;
    private static final long DEFAULT_VISION_INTERNAL_CAPACITY = 300L;
    private static final long DEFAULT_VISION_INTERNAL_REFILL_TOKENS = 300L;
    private static final long DEFAULT_VISION_INTERNAL_REFILL_SECONDS = 60L;

    @ConstructorBinding
    public PowerlinkRateLimitProperties {
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L
        );
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds,
            long ipWriteCapacity,
            long ipWriteRefillTokens,
            long ipWriteRefillSeconds,
            long staffWriteCapacity,
            long staffWriteRefillTokens,
            long staffWriteRefillSeconds,
            long staffLoginCapacity,
            long staffLoginRefillTokens,
            long staffLoginRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                ipWriteCapacity,
                ipWriteRefillTokens,
                ipWriteRefillSeconds,
                staffWriteCapacity,
                staffWriteRefillTokens,
                staffWriteRefillSeconds,
                staffLoginCapacity,
                staffLoginRefillTokens,
                staffLoginRefillSeconds,
                0L,
                0L,
                0L
        );
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds,
            long ipWriteCapacity,
            long ipWriteRefillTokens,
            long ipWriteRefillSeconds,
            long staffWriteCapacity,
            long staffWriteRefillTokens,
            long staffWriteRefillSeconds,
            long staffLoginCapacity,
            long staffLoginRefillTokens,
            long staffLoginRefillSeconds,
            long passwordResetCapacity,
            long passwordResetRefillTokens,
            long passwordResetRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                ipWriteCapacity,
                ipWriteRefillTokens,
                ipWriteRefillSeconds,
                staffWriteCapacity,
                staffWriteRefillTokens,
                staffWriteRefillSeconds,
                staffLoginCapacity,
                staffLoginRefillTokens,
                staffLoginRefillSeconds,
                passwordResetCapacity,
                passwordResetRefillTokens,
                passwordResetRefillSeconds,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L
        );
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds,
            long ipWriteCapacity,
            long ipWriteRefillTokens,
            long ipWriteRefillSeconds,
            long staffWriteCapacity,
            long staffWriteRefillTokens,
            long staffWriteRefillSeconds,
            long staffLoginCapacity,
            long staffLoginRefillTokens,
            long staffLoginRefillSeconds,
            long passwordResetCapacity,
            long passwordResetRefillTokens,
            long passwordResetRefillSeconds,
            long staffLookupCapacity,
            long staffLookupRefillTokens,
            long staffLookupRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                ipWriteCapacity,
                ipWriteRefillTokens,
                ipWriteRefillSeconds,
                staffWriteCapacity,
                staffWriteRefillTokens,
                staffWriteRefillSeconds,
                staffLoginCapacity,
                staffLoginRefillTokens,
                staffLoginRefillSeconds,
                passwordResetCapacity,
                passwordResetRefillTokens,
                passwordResetRefillSeconds,
                staffLookupCapacity,
                staffLookupRefillTokens,
                staffLookupRefillSeconds,
                0L,
                0L,
                0L
        );
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds,
            long ipWriteCapacity,
            long ipWriteRefillTokens,
            long ipWriteRefillSeconds,
            long staffWriteCapacity,
            long staffWriteRefillTokens,
            long staffWriteRefillSeconds,
            long staffLoginCapacity,
            long staffLoginRefillTokens,
            long staffLoginRefillSeconds,
            long passwordResetCapacity,
            long passwordResetRefillTokens,
            long passwordResetRefillSeconds,
            long staffLookupCapacity,
            long staffLookupRefillTokens,
            long staffLookupRefillSeconds,
            long changePasswordCapacity,
            long changePasswordRefillTokens,
            long changePasswordRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                ipWriteCapacity,
                ipWriteRefillTokens,
                ipWriteRefillSeconds,
                staffWriteCapacity,
                staffWriteRefillTokens,
                staffWriteRefillSeconds,
                staffLoginCapacity,
                staffLoginRefillTokens,
                staffLoginRefillSeconds,
                passwordResetCapacity,
                passwordResetRefillTokens,
                passwordResetRefillSeconds,
                staffLookupCapacity,
                staffLookupRefillTokens,
                staffLookupRefillSeconds,
                changePasswordCapacity,
                changePasswordRefillTokens,
                changePasswordRefillSeconds,
                0L,
                0L,
                0L,
                0L,
                0L,
                0L
        );
    }

    public PowerlinkRateLimitProperties(
            boolean enabled,
            long authCapacity,
            long authRefillTokens,
            long authRefillSeconds,
            long writeCapacity,
            long writeRefillTokens,
            long writeRefillSeconds,
            long readCapacity,
            long readRefillTokens,
            long readRefillSeconds,
            long ipWriteCapacity,
            long ipWriteRefillTokens,
            long ipWriteRefillSeconds,
            long staffWriteCapacity,
            long staffWriteRefillTokens,
            long staffWriteRefillSeconds,
            long staffLoginCapacity,
            long staffLoginRefillTokens,
            long staffLoginRefillSeconds,
            long passwordResetCapacity,
            long passwordResetRefillTokens,
            long passwordResetRefillSeconds,
            long staffLookupCapacity,
            long staffLookupRefillTokens,
            long staffLookupRefillSeconds,
            long changePasswordCapacity,
            long changePasswordRefillTokens,
            long changePasswordRefillSeconds,
            long emailVerificationCapacity,
            long emailVerificationRefillTokens,
            long emailVerificationRefillSeconds
    ) {
        this(
                enabled,
                authCapacity,
                authRefillTokens,
                authRefillSeconds,
                writeCapacity,
                writeRefillTokens,
                writeRefillSeconds,
                readCapacity,
                readRefillTokens,
                readRefillSeconds,
                ipWriteCapacity,
                ipWriteRefillTokens,
                ipWriteRefillSeconds,
                staffWriteCapacity,
                staffWriteRefillTokens,
                staffWriteRefillSeconds,
                staffLoginCapacity,
                staffLoginRefillTokens,
                staffLoginRefillSeconds,
                passwordResetCapacity,
                passwordResetRefillTokens,
                passwordResetRefillSeconds,
                staffLookupCapacity,
                staffLookupRefillTokens,
                staffLookupRefillSeconds,
                changePasswordCapacity,
                changePasswordRefillTokens,
                changePasswordRefillSeconds,
                emailVerificationCapacity,
                emailVerificationRefillTokens,
                emailVerificationRefillSeconds,
                0L,
                0L,
                0L
        );
    }

    public long effectiveIpWriteCapacity() {
        return ipWriteCapacity > 0L ? ipWriteCapacity : writeCapacity;
    }

    public long effectiveIpWriteRefillTokens() {
        return ipWriteRefillTokens > 0L ? ipWriteRefillTokens : writeRefillTokens;
    }

    public long effectiveIpWriteRefillSeconds() {
        return ipWriteRefillSeconds > 0L ? ipWriteRefillSeconds : writeRefillSeconds;
    }

    public long effectiveStaffWriteCapacity() {
        return staffWriteCapacity > 0L ? staffWriteCapacity : writeCapacity;
    }

    public long effectiveStaffWriteRefillTokens() {
        return staffWriteRefillTokens > 0L ? staffWriteRefillTokens : writeRefillTokens;
    }

    public long effectiveStaffWriteRefillSeconds() {
        return staffWriteRefillSeconds > 0L ? staffWriteRefillSeconds : writeRefillSeconds;
    }

    public long effectiveStaffLoginCapacity() {
        return staffLoginCapacity > 0L ? staffLoginCapacity : authCapacity;
    }

    public long effectiveStaffLoginRefillTokens() {
        return staffLoginRefillTokens > 0L ? staffLoginRefillTokens : authRefillTokens;
    }

    public long effectiveStaffLoginRefillSeconds() {
        return staffLoginRefillSeconds > 0L ? staffLoginRefillSeconds : authRefillSeconds;
    }

    public long effectivePasswordResetCapacity() {
        return passwordResetCapacity > 0L ? passwordResetCapacity : authCapacity;
    }

    public long effectivePasswordResetRefillTokens() {
        return passwordResetRefillTokens > 0L ? passwordResetRefillTokens : authRefillTokens;
    }

    public long effectivePasswordResetRefillSeconds() {
        return passwordResetRefillSeconds > 0L ? passwordResetRefillSeconds : authRefillSeconds;
    }

    public long effectiveStaffLookupCapacity() {
        return staffLookupCapacity > 0L ? staffLookupCapacity : DEFAULT_STAFF_LOOKUP_CAPACITY;
    }

    public long effectiveStaffLookupRefillTokens() {
        return staffLookupRefillTokens > 0L ? staffLookupRefillTokens : DEFAULT_STAFF_LOOKUP_REFILL_TOKENS;
    }

    public long effectiveStaffLookupRefillSeconds() {
        return staffLookupRefillSeconds > 0L ? staffLookupRefillSeconds : DEFAULT_STAFF_LOOKUP_REFILL_SECONDS;
    }

    public long effectiveChangePasswordCapacity() {
        return changePasswordCapacity > 0L ? changePasswordCapacity : effectivePasswordResetCapacity();
    }

    public long effectiveChangePasswordRefillTokens() {
        return changePasswordRefillTokens > 0L ? changePasswordRefillTokens : effectivePasswordResetRefillTokens();
    }

    public long effectiveChangePasswordRefillSeconds() {
        return changePasswordRefillSeconds > 0L ? changePasswordRefillSeconds : effectivePasswordResetRefillSeconds();
    }

    public long effectiveEmailVerificationCapacity() {
        return emailVerificationCapacity > 0L ? emailVerificationCapacity : effectivePasswordResetCapacity();
    }

    public long effectiveEmailVerificationRefillTokens() {
        return emailVerificationRefillTokens > 0L
                ? emailVerificationRefillTokens
                : effectivePasswordResetRefillTokens();
    }

    public long effectiveEmailVerificationRefillSeconds() {
        return emailVerificationRefillSeconds > 0L
                ? emailVerificationRefillSeconds
                : effectivePasswordResetRefillSeconds();
    }

    public long effectiveVisionInternalCapacity() {
        return visionInternalCapacity > 0L ? visionInternalCapacity : DEFAULT_VISION_INTERNAL_CAPACITY;
    }

    public long effectiveVisionInternalRefillTokens() {
        return visionInternalRefillTokens > 0L
                ? visionInternalRefillTokens
                : DEFAULT_VISION_INTERNAL_REFILL_TOKENS;
    }

    public long effectiveVisionInternalRefillSeconds() {
        return visionInternalRefillSeconds > 0L
                ? visionInternalRefillSeconds
                : DEFAULT_VISION_INTERNAL_REFILL_SECONDS;
    }
}
