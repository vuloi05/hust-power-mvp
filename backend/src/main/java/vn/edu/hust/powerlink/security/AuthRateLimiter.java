package vn.edu.hust.powerlink.security;

import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.caffeine.Bucket4jCaffeine;
import io.github.bucket4j.distributed.ExpirationAfterWriteStrategy;
import io.github.bucket4j.distributed.proxy.ProxyManager;
import java.time.Duration;
import java.util.Locale;
import java.util.function.Supplier;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.common.exception.RateLimitExceededException;
import vn.edu.hust.powerlink.config.PowerlinkRateLimitProperties;

@Component
public class AuthRateLimiter {

    private static final long MAX_BUCKET_ENTRIES = 50_000L;
    private static final long BUCKET_EXPIRY_MINUTES = 5L;
    private static final double NANOS_PER_SECOND = 1_000_000_000.0;

    private final PowerlinkRateLimitProperties properties;
    private final ProxyManager<String> proxyManager;

    public AuthRateLimiter(PowerlinkRateLimitProperties properties) {
        this.properties = properties;
        this.proxyManager = Bucket4jCaffeine.<String>builderFor(
                        Caffeine.newBuilder().maximumSize(MAX_BUCKET_ENTRIES)
                )
                .expirationAfterWrite(
                        ExpirationAfterWriteStrategy.basedOnTimeForRefillingBucketUpToMax(
                                Duration.ofMinutes(BUCKET_EXPIRY_MINUTES)
                        )
                )
                .build();
    }

    public static AuthRateLimiter disabled() {
        return new AuthRateLimiter(new PowerlinkRateLimitProperties(false, 0L, 0L, 0L, 0L, 0L, 0L, 0L, 0L, 0L));
    }

    public void checkLoginIdentifier(String identifier) {
        consume(
                "login",
                identifier,
                properties.effectiveStaffLoginCapacity(),
                properties.effectiveStaffLoginRefillTokens(),
                properties.effectiveStaffLoginRefillSeconds()
        );
    }

    public void checkPasswordResetIdentifier(String identifier) {
        consume(
                "pwdreset",
                identifier,
                properties.effectivePasswordResetCapacity(),
                properties.effectivePasswordResetRefillTokens(),
                properties.effectivePasswordResetRefillSeconds()
        );
    }

    public void checkChangePasswordIdentifier(String identifier) {
        consume(
                "chgpwd",
                identifier,
                properties.effectiveChangePasswordCapacity(),
                properties.effectiveChangePasswordRefillTokens(),
                properties.effectiveChangePasswordRefillSeconds()
        );
    }

    public void checkAvatarUploadIdentifier(String identifier) {
        consume(
                "avatar",
                identifier,
                properties.effectiveChangePasswordCapacity(),
                properties.effectiveChangePasswordRefillTokens(),
                properties.effectiveChangePasswordRefillSeconds()
        );
    }

    public void checkEmailVerificationIdentifier(String identifier) {
        consume(
                "verify",
                identifier,
                properties.effectiveEmailVerificationCapacity(),
                properties.effectiveEmailVerificationRefillTokens(),
                properties.effectiveEmailVerificationRefillSeconds()
        );
    }

    private void consume(
            String scope,
            String rawIdentifier,
            long capacity,
            long refillTokens,
            long refillSeconds
    ) {
        if (!properties.enabled() || rawIdentifier == null) {
            return;
        }
        String normalized = rawIdentifier.trim().toLowerCase(Locale.ROOT);
        if (normalized.isEmpty()) {
            return;
        }
        Supplier<BucketConfiguration> configSupplier = () -> BucketConfiguration.builder()
                .addLimit(limit -> limit.capacity(Math.max(1L, capacity))
                        .refillGreedy(Math.max(1L, refillTokens), Duration.ofSeconds(Math.max(1L, refillSeconds))))
                .build();
        ConsumptionProbe probe = proxyManager.builder()
                .build(scope + ":id:" + normalized, configSupplier)
                .tryConsumeAndReturnRemaining(1L);
        if (!probe.isConsumed()) {
            long retrySeconds = Math.max(1L, (long) Math.ceil(probe.getNanosToWaitForRefill() / NANOS_PER_SECOND));
            throw new RateLimitExceededException("Too many authentication attempts.", retrySeconds);
        }
    }
}
