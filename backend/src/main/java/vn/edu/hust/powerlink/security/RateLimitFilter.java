package vn.edu.hust.powerlink.security;

import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.caffeine.Bucket4jCaffeine;
import io.github.bucket4j.distributed.ExpirationAfterWriteStrategy;
import io.github.bucket4j.distributed.proxy.ProxyManager;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.common.validation.StudentCodeValidator;
import vn.edu.hust.powerlink.config.PowerlinkRateLimitProperties;
import vn.edu.hust.powerlink.vision.VisionHmacAuthFilter;
import vn.edu.hust.powerlink.vision.VisionPaths;

public class RateLimitFilter extends OncePerRequestFilter {

    public static final String HEADER_RATE_LIMIT_REMAINING = "X-RateLimit-Remaining";

    private static final long MAX_BUCKET_ENTRIES = 50_000L;
    private static final long BUCKET_EXPIRY_MINUTES = 5L;
    private static final double NANOS_PER_SECOND = 1_000_000_000.0;
    private static final String AUTH_PREFIX = "/api/v1/auth";
    private static final String AUTH_ME_PATH = "/api/v1/auth/me";
    private static final String AUTH_SESSION_PATH = "/api/v1/auth/session";
    private static final String AUTH_PROVIDERS_PATH = "/api/v1/auth/providers";
    private static final String LOGIN_PATH = "/api/v1/auth/login";
    private static final String STAFF_LOGIN_PATH = "/api/v1/auth/staff-login";
    private static final String FORGOT_PASSWORD_PATH = "/api/v1/auth/forgot-password";
    private static final String RESET_PASSWORD_PATH = "/api/v1/auth/reset-password";
    private static final String RESEND_VERIFICATION_PATH = "/api/v1/auth/resend-verification";
    private static final String CHANGE_PASSWORD_PATH = "/api/v1/auth/change-password";
    private static final String STAFF_LOAN_LOOKUP_PATH = "/api/v1/staff/loans/lookup";
    private static final String STUDENT_LENDING_EVENTS_PATH = "/api/v1/me/lending/events";
    private static final String KEY_IP_SEP = ":ip:";
    private static final String KEY_STU_SEP = ":stu:";
    private static final String KEY_USR_SEP = ":usr:";
    private static final String KEY_CAM_SEP = ":cam:";
    private static final Pattern SAFE_CAMERA_KEY_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,32}$");
    private static final String UNKNOWN_IP = "unknown";

    private final PowerlinkRateLimitProperties properties;
    private final ProblemResponseWriter problemResponseWriter;
    private final TokenService tokenService;
    private final ProxyManager<String> proxyManager;

    public RateLimitFilter(
            PowerlinkRateLimitProperties properties,
            ProblemResponseWriter problemResponseWriter,
            TokenService tokenService
    ) {
        this.properties = properties;
        this.problemResponseWriter = problemResponseWriter;
        this.tokenService = tokenService;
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

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!properties.enabled()) {
            return true;
        }
        if (HttpMethod.OPTIONS.matches(request.getMethod())) {
            return true;
        }
        String uri = request.getRequestURI();
        if (STUDENT_LENDING_EVENTS_PATH.equals(uri) && HttpMethod.GET.matches(request.getMethod())) {
            // SSE stream capacity and abuse bounds are enforced per student by StudentLendingEventBroker.
            return true;
        }
        if (VisionPaths.isRoomEventsPath(uri) && HttpMethod.GET.matches(request.getMethod())) {
            // Room SSE stream capacity is enforced by RoomVisionEventBroker.
            return true;
        }
        return uri == null
                || "/api/health".equals(uri)
                || "/actuator/health".equals(uri)
                || uri.startsWith("/actuator/health/");
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String clientIp = request.getRemoteAddr() == null ? UNKNOWN_IP : request.getRemoteAddr();
        String uri = request.getRequestURI();
        String method = request.getMethod();

        if (VisionPaths.isInternalVisionPath(uri)) {
            String rawCam = request.getHeader(VisionHmacAuthFilter.HEADER_CAMERA_CODE);
            String visionKey = (rawCam != null && SAFE_CAMERA_KEY_PATTERN.matcher(rawCam.trim()).matches())
                    ? BucketGroup.VISION_INTERNAL.name() + KEY_CAM_SEP + rawCam.trim()
                    : BucketGroup.VISION_INTERNAL.name() + KEY_IP_SEP + clientIp;
            ConsumptionProbe visionProbe = consume(visionKey, BucketGroup.VISION_INTERNAL);
            if (!visionProbe.isConsumed()) {
                rejectRateLimited(response, request, visionProbe);
                return;
            }
            response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(visionProbe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        if (uri != null && uri.startsWith(AUTH_PREFIX)
                && !(AUTH_ME_PATH.equals(uri) && HttpMethod.GET.matches(method))
                && !(AUTH_SESSION_PATH.equals(uri)
                        && (HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method)))
                && !AUTH_PROVIDERS_PATH.equals(uri)) {
            BucketGroup authGroup = resolveAuthBucketGroup(uri);
            ConsumptionProbe authProbe = consume(authGroup.name() + KEY_IP_SEP + clientIp, authGroup);
            if (!authProbe.isConsumed()) {
                rejectRateLimited(response, request, authProbe);
                return;
            }
            response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(authProbe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        if ((HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method))
                && STAFF_LOAN_LOOKUP_PATH.equals(uri)) {
            AuthContext lookupAuth = resolveAuthContext(request);
            String lookupKey = lookupAuth.privilegedUsername()
                    .map(user -> BucketGroup.STAFF_LOOKUP.name() + KEY_USR_SEP + user)
                    .orElseGet(() -> BucketGroup.STAFF_LOOKUP.name() + KEY_IP_SEP + clientIp);
            ConsumptionProbe lookupProbe = consume(lookupKey, BucketGroup.STAFF_LOOKUP);
            if (!lookupProbe.isConsumed()) {
                rejectRateLimited(response, request, lookupProbe);
                return;
            }
            response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(lookupProbe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        if (HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method)) {
            ConsumptionProbe readProbe = consume(BucketGroup.READ.name() + KEY_IP_SEP + clientIp, BucketGroup.READ);
            if (!readProbe.isConsumed()) {
                rejectRateLimited(response, request, readProbe);
                return;
            }
            response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(readProbe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        AuthContext authContext = resolveAuthContext(request);
        if (authContext.privilegedUsername().isPresent()) {
            String privilegedUser = authContext.privilegedUsername().get();
            ConsumptionProbe staffUserProbe = consume(
                    BucketGroup.STAFF_WRITE.name() + KEY_USR_SEP + privilegedUser,
                    BucketGroup.STAFF_WRITE
            );
            if (!staffUserProbe.isConsumed()) {
                rejectRateLimited(response, request, staffUserProbe);
                return;
            }
            ConsumptionProbe staffIpProbe = consume(
                    BucketGroup.STAFF_WRITE.name() + KEY_IP_SEP + clientIp,
                    BucketGroup.STAFF_WRITE
            );
            if (!staffIpProbe.isConsumed()) {
                rejectRateLimited(response, request, staffIpProbe);
                return;
            }
            long remaining = Math.min(staffUserProbe.getRemainingTokens(), staffIpProbe.getRemainingTokens());
            response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(remaining));
            filterChain.doFilter(request, response);
            return;
        }

        long remaining = Long.MAX_VALUE;
        // Consume per-student buckets BEFORE the shared NAT IP bucket so one noisy student cannot drain campus NAT.
        for (String studentCode : authContext.studentCodes()) {
            ConsumptionProbe studentProbe = consume(
                    BucketGroup.WRITE.name() + KEY_STU_SEP + studentCode,
                    BucketGroup.WRITE
            );
            if (!studentProbe.isConsumed()) {
                rejectRateLimited(response, request, studentProbe);
                return;
            }
            remaining = Math.min(remaining, studentProbe.getRemainingTokens());
        }

        ConsumptionProbe ipProbe = consume(
                BucketGroup.WRITE_IP.name() + KEY_IP_SEP + clientIp,
                BucketGroup.WRITE_IP
        );
        if (!ipProbe.isConsumed()) {
            rejectRateLimited(response, request, ipProbe);
            return;
        }
        remaining = Math.min(remaining, ipProbe.getRemainingTokens());

        response.setHeader(HEADER_RATE_LIMIT_REMAINING, Long.toString(remaining));
        filterChain.doFilter(request, response);
    }

    private ConsumptionProbe consume(String key, BucketGroup group) {
        Supplier<BucketConfiguration> configSupplier = () -> configurationFor(group);
        return proxyManager.builder()
                .build(key, configSupplier)
                .tryConsumeAndReturnRemaining(1L);
    }

    private AuthContext resolveAuthContext(HttpServletRequest request) {
        String rawToken = BearerAuthFilter.extractRawToken(request);
        if (rawToken == null) {
            // Throttle unauthenticated callers strictly by IP so X-Student-Code cannot drain a student's bucket.
            return new AuthContext(Set.of(), Optional.empty());
        }

        Optional<TokenService.VerifiedToken> verified = tokenService.verify(rawToken);
        if (verified.isEmpty()) {
            // Never trust X-Student-Code when a Bearer token or session cookie is present but invalid or expired.
            return new AuthContext(Set.of(), Optional.empty());
        }
        TokenService.VerifiedToken token = verified.get();
        if (TokenService.AUTH_METHOD_STUDENT_SESSION.equals(token.authMethod())) {
            return new AuthContext(Set.of(), Optional.empty());
        }
        if ((TokenService.ROLE_STAFF.equals(token.role()) || TokenService.ROLE_ADMIN.equals(token.role()))
                && token.subject() != null
                && !token.subject().isBlank()) {
            return new AuthContext(Set.of(), Optional.of(token.subject()));
        }
        String studentCode = (token.studentCode() != null && !token.studentCode().isBlank())
                ? token.studentCode()
                : token.subject();
        if (TokenService.ROLE_STUDENT.equals(token.role())
                && StudentCodeValidator.isValidFormat(studentCode)) {
            return new AuthContext(Set.of(studentCode), Optional.empty());
        }
        return new AuthContext(Set.of(), Optional.empty());
    }

    private void rejectRateLimited(
            HttpServletResponse response,
            HttpServletRequest request,
            ConsumptionProbe probe
    ) throws IOException {
        long retrySeconds = Math.max(1L, (long) Math.ceil(probe.getNanosToWaitForRefill() / NANOS_PER_SECOND));
        response.setHeader(HEADER_RATE_LIMIT_REMAINING, "0");
        response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(retrySeconds));
        problemResponseWriter.writeProblemResponse(
                response,
                request,
                HttpStatus.TOO_MANY_REQUESTS,
                "RATE_LIMIT_EXCEEDED",
                "rate-limit-exceeded"
        );
    }

    private BucketConfiguration configurationFor(BucketGroup group) {
        return switch (group) {
            case AUTH -> buildConfig(
                    properties.authCapacity(),
                    properties.authRefillTokens(),
                    properties.authRefillSeconds()
            );
            case STAFF_LOGIN -> buildConfig(
                    properties.effectiveStaffLoginCapacity(),
                    properties.effectiveStaffLoginRefillTokens(),
                    properties.effectiveStaffLoginRefillSeconds()
            );
            case PASSWORD_RESET -> buildConfig(
                    properties.effectivePasswordResetCapacity(),
                    properties.effectivePasswordResetRefillTokens(),
                    properties.effectivePasswordResetRefillSeconds()
            );
            case CHANGE_PASSWORD -> buildConfig(
                    properties.effectiveChangePasswordCapacity(),
                    properties.effectiveChangePasswordRefillTokens(),
                    properties.effectiveChangePasswordRefillSeconds()
            );
            case WRITE -> buildConfig(
                    properties.writeCapacity(),
                    properties.writeRefillTokens(),
                    properties.writeRefillSeconds()
            );
            case WRITE_IP -> buildConfig(
                    properties.effectiveIpWriteCapacity(),
                    properties.effectiveIpWriteRefillTokens(),
                    properties.effectiveIpWriteRefillSeconds()
            );
            case STAFF_WRITE -> buildConfig(
                    properties.effectiveStaffWriteCapacity(),
                    properties.effectiveStaffWriteRefillTokens(),
                    properties.effectiveStaffWriteRefillSeconds()
            );
            case STAFF_LOOKUP -> buildConfig(
                    properties.effectiveStaffLookupCapacity(),
                    properties.effectiveStaffLookupRefillTokens(),
                    properties.effectiveStaffLookupRefillSeconds()
            );
            case READ -> buildConfig(
                    properties.readCapacity(),
                    properties.readRefillTokens(),
                    properties.readRefillSeconds()
            );
            case VISION_INTERNAL -> buildConfig(
                    properties.effectiveVisionInternalCapacity(),
                    properties.effectiveVisionInternalRefillTokens(),
                    properties.effectiveVisionInternalRefillSeconds()
            );
        };
    }

    private BucketConfiguration buildConfig(long capacity, long refillTokens, long refillSeconds) {
        long safeCapacity = Math.max(1L, capacity);
        long safeRefill = Math.max(1L, refillTokens);
        long safeSeconds = Math.max(1L, refillSeconds);
        return BucketConfiguration.builder()
                .addLimit(limit -> limit.capacity(safeCapacity)
                        .refillGreedy(safeRefill, Duration.ofSeconds(safeSeconds)))
                .build();
    }

    private static BucketGroup resolveAuthBucketGroup(String uri) {
        if (LOGIN_PATH.equals(uri) || uri.startsWith(STAFF_LOGIN_PATH)) {
            return BucketGroup.STAFF_LOGIN;
        }
        if (FORGOT_PASSWORD_PATH.equals(uri)
                || RESET_PASSWORD_PATH.equals(uri)
                || RESEND_VERIFICATION_PATH.equals(uri)) {
            return BucketGroup.PASSWORD_RESET;
        }
        if (CHANGE_PASSWORD_PATH.equals(uri)) {
            return BucketGroup.CHANGE_PASSWORD;
        }
        return BucketGroup.AUTH;
    }

    private record AuthContext(Set<String> studentCodes, Optional<String> privilegedUsername) {
    }

    private enum BucketGroup {
        AUTH,
        STAFF_LOGIN,
        PASSWORD_RESET,
        CHANGE_PASSWORD,
        WRITE,
        WRITE_IP,
        STAFF_WRITE,
        STAFF_LOOKUP,
        READ,
        VISION_INTERNAL
    }
}
