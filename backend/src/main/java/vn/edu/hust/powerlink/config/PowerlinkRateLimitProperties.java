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
        long passwordResetRefillSeconds
) {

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
}
