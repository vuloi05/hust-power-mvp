package vn.edu.hust.powerlink.security;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@Service
public final class TokenService {

    public static final String ROLE_STUDENT = "ROLE_STUDENT";
    public static final String ROLE_STAFF = "ROLE_STAFF";
    public static final String ROLE_ADMIN = "ROLE_ADMIN";
    public static final String TOKEN_TYPE_ACCESS = "access";
    public static final String TOKEN_TYPE_REFRESH = "refresh";
    public static final String AUTH_METHOD_STUDENT_SESSION = "student_session";
    public static final String AUTH_METHOD_ACCOUNT = "account";

    private static final Logger log = LoggerFactory.getLogger(TokenService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final String SHA_256 = "SHA-256";
    private static final String JWT_ALG_HS256 = "HS256";
    private static final String JWT_TYP = "JWT";
    private static final String PROD_PROFILE = "prod";
    private static final int SECRET_KEY_BYTES = 32;
    private static final long DEFAULT_STUDENT_TTL_MINUTES = 240L;
    private static final long DEFAULT_STAFF_TTL_MINUTES = 480L;
    private static final long SECONDS_PER_MINUTE = 60L;
    private static final long SECONDS_PER_DAY = 86_400L;
    private static final long MAX_REVOKED_TOKENS = 50_000L;
    private static final long REVOCATION_BUFFER_MINUTES = 5L;

    private final byte[] signingKey;
    private final String jwtIssuer;
    private final long studentTtlMinutes;
    private final long staffTtlMinutes;
    private final long accessTtlMinutes;
    private final long refreshTtlDays;
    private final Clock clock;
    private final JsonMapper jsonMapper;
    private final String encodedJwtHeader;
    private final AtomicLong tokenSequence = new AtomicLong(0L);
    private final Cache<String, Boolean> revokedTokenIds;
    private final Cache<String, Long> userRevokedBeforeSequence;

    public TokenService(
            PowerlinkSecurityProperties properties,
            Clock clock,
            JsonMapper jsonMapper
    ) {
        this(properties, clock, jsonMapper, null);
    }

    @Autowired
    public TokenService(
            PowerlinkSecurityProperties properties,
            Clock clock,
            JsonMapper jsonMapper,
            Environment environment
    ) {
        validateProdSecret(properties.authSecret(), environment);
        this.signingKey = initializeKey(properties.authSecret());
        this.jwtIssuer = properties.effectiveJwtIssuer();
        this.studentTtlMinutes = properties.studentTokenTtlMinutes() > 0L
                ? properties.studentTokenTtlMinutes()
                : DEFAULT_STUDENT_TTL_MINUTES;
        this.staffTtlMinutes = properties.staffTokenTtlMinutes() > 0L
                ? properties.staffTokenTtlMinutes()
                : DEFAULT_STAFF_TTL_MINUTES;
        this.accessTtlMinutes = properties.effectiveAccessTtlMinutes();
        this.refreshTtlDays = properties.effectiveRefreshTtlDays();
        this.clock = clock;
        this.jsonMapper = jsonMapper;
        this.encodedJwtHeader = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(jsonMapper.writeValueAsBytes(new JwtHeader(JWT_ALG_HS256, JWT_TYP)));

        long maxTtlMinutes = Math.max(
                Math.max(this.studentTtlMinutes, this.staffTtlMinutes),
                this.accessTtlMinutes
        );
        this.revokedTokenIds = Caffeine.newBuilder()
                .maximumSize(MAX_REVOKED_TOKENS)
                .expireAfterWrite(Duration.ofMinutes(maxTtlMinutes + REVOCATION_BUFFER_MINUTES))
                .build();
        this.userRevokedBeforeSequence = Caffeine.newBuilder()
                .maximumSize(MAX_REVOKED_TOKENS)
                .expireAfterWrite(Duration.ofMinutes(maxTtlMinutes + REVOCATION_BUFFER_MINUTES))
                .build();
    }

    public IssuedToken issueStudentToken(String studentCode) {
        return issueStudentToken(studentCode, 1L);
    }

    public IssuedToken issueStudentToken(String studentCode, long tokenVersion) {
        long version = Math.max(1L, tokenVersion);
        return issueToken(
                studentCode,
                ROLE_STUDENT,
                null,
                studentCode,
                studentCode,
                version,
                false,
                TOKEN_TYPE_ACCESS,
                studentTtlMinutes * SECONDS_PER_MINUTE,
                AUTH_METHOD_STUDENT_SESSION
        );
    }

    public IssuedToken issueStaffToken(String username, String counterCode) {
        return issueStaffToken(username, counterCode, 1L);
    }

    public IssuedToken issueStaffToken(String username, String counterCode, long tokenVersion) {
        long version = Math.max(1L, tokenVersion);
        return issueToken(
                username,
                ROLE_STAFF,
                counterCode,
                username,
                null,
                version,
                false,
                TOKEN_TYPE_ACCESS,
                staffTtlMinutes * SECONDS_PER_MINUTE,
                AUTH_METHOD_ACCOUNT
        );
    }

    public IssuedToken issueAdminToken(String username, String displayName) {
        String resolvedDisplayName = (displayName == null || displayName.isBlank()) ? username : displayName;
        return issueToken(
                username,
                ROLE_ADMIN,
                null,
                resolvedDisplayName,
                null,
                1L,
                false,
                TOKEN_TYPE_ACCESS,
                staffTtlMinutes * SECONDS_PER_MINUTE,
                AUTH_METHOD_ACCOUNT
        );
    }

    public IssuedToken issueAccessToken(AppUserAccountView account) {
        String resolvedDisplayName = (account.getDisplayName() == null || account.getDisplayName().isBlank())
                ? account.getUsername()
                : account.getDisplayName();
        long version = Math.max(1L, account.getTokenVersion());
        return issueToken(
                account.getUsername(),
                account.getRole(),
                account.getCounterCode(),
                resolvedDisplayName,
                account.getStudentCode(),
                version,
                account.isMustSetPassword(),
                TOKEN_TYPE_ACCESS,
                accessTtlMinutes * SECONDS_PER_MINUTE,
                AUTH_METHOD_ACCOUNT
        );
    }

    public IssuedToken issueRefreshToken(AppUserAccountView account) {
        String resolvedDisplayName = (account.getDisplayName() == null || account.getDisplayName().isBlank())
                ? account.getUsername()
                : account.getDisplayName();
        long version = Math.max(1L, account.getTokenVersion());
        return issueToken(
                account.getUsername(),
                account.getRole(),
                account.getCounterCode(),
                resolvedDisplayName,
                account.getStudentCode(),
                version,
                account.isMustSetPassword(),
                TOKEN_TYPE_REFRESH,
                refreshTtlDays * SECONDS_PER_DAY,
                AUTH_METHOD_ACCOUNT
        );
    }

    public long getAccessTtlSeconds() {
        return accessTtlMinutes * SECONDS_PER_MINUTE;
    }

    public long getRefreshTtlSeconds() {
        return refreshTtlDays * SECONDS_PER_DAY;
    }

    public String signHmacPayload(String rawPayload) {
        byte[] sig = computeHmac(rawPayload.getBytes(StandardCharsets.US_ASCII));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(sig);
    }

    public boolean verifyHmacPayload(String rawPayload, String encodedSignature) {
        if (rawPayload == null || encodedSignature == null || encodedSignature.isBlank()
                || encodedSignature.indexOf('=') >= 0) {
            return false;
        }
        try {
            byte[] actualSig = Base64.getUrlDecoder().decode(encodedSignature);
            byte[] expectedSig = computeHmac(rawPayload.getBytes(StandardCharsets.US_ASCII));
            return MessageDigest.isEqual(expectedSig, actualSig);
        } catch (IllegalArgumentException expected) {
            return false;
        }
    }

    private IssuedToken issueToken(
            String subject,
            String role,
            String counterCode,
            String displayName,
            String studentCode,
            long tokenVersion,
            boolean mustSetPassword,
            String tokenType,
            long ttlSeconds,
            String authMethod
    ) {
        Instant now = Instant.now(clock);
        Instant expiresAt = now.plusSeconds(ttlSeconds);
        long sequence = tokenSequence.incrementAndGet();
        String jti = UUID.randomUUID().toString();
        JwtClaims claims = new JwtClaims(
                jwtIssuer,
                subject,
                now.getEpochSecond(),
                expiresAt.getEpochSecond(),
                jti,
                role,
                tokenVersion,
                tokenType,
                counterCode,
                studentCode,
                displayName,
                mustSetPassword,
                sequence,
                authMethod
        );
        return sign(claims, expiresAt, jti);
    }

    public void revoke(String rawToken) {
        Optional<JwtClaims> parsed = parseValidClaims(rawToken, null);
        if (parsed.isEmpty()) {
            return;
        }
        String revocationKey = resolveRevocationKey(parsed.get(), rawToken);
        revokedTokenIds.put(revocationKey, Boolean.TRUE);
    }

    public void revokeAllForUser(String username) {
        if (username == null || username.isBlank()) {
            return;
        }
        String normalized = username.trim();
        long cutoffSequence = tokenSequence.incrementAndGet();
        userRevokedBeforeSequence.asMap().merge(normalized, cutoffSequence, (a, b) -> Math.max(a, b));
    }

    public Optional<VerifiedToken> verify(String rawToken) {
        return verifyWithExpectedType(rawToken, TOKEN_TYPE_ACCESS);
    }

    public Optional<VerifiedToken> verifyRefreshToken(String rawToken) {
        return verifyWithExpectedType(rawToken, TOKEN_TYPE_REFRESH);
    }

    private Optional<VerifiedToken> verifyWithExpectedType(String rawToken, String expectedType) {
        Optional<JwtClaims> parsed = parseValidClaims(rawToken, expectedType);
        if (parsed.isEmpty()) {
            return Optional.empty();
        }
        JwtClaims claims = parsed.get();
        String revocationKey = resolveRevocationKey(claims, rawToken);
        if (revokedTokenIds.getIfPresent(revocationKey) != null) {
            return Optional.empty();
        }
        Long minSequence = userRevokedBeforeSequence.getIfPresent(claims.sub());
        if (minSequence != null && claims.seq() < minSequence) {
            return Optional.empty();
        }
        Instant expiresAt = Instant.ofEpochSecond(claims.exp());
        return Optional.of(new VerifiedToken(
                claims.sub(),
                claims.role(),
                claims.counterCode(),
                claims.displayName(),
                claims.studentCode(),
                expiresAt,
                claims.jti(),
                claims.ver(),
                claims.type(),
                claims.mustSetPassword(),
                claims.am()
        ));
    }

    private Optional<JwtClaims> parseValidClaims(String rawToken, String expectedType) {
        if (rawToken == null || rawToken.isBlank()) {
            return Optional.empty();
        }
        int firstDot = rawToken.indexOf('.');
        int secondDot = rawToken.lastIndexOf('.');
        if (firstDot <= 0 || secondDot <= firstDot + 1 || secondDot >= rawToken.length() - 1) {
            return Optional.empty();
        }
        String headerSegment = rawToken.substring(0, firstDot);
        String payloadSegment = rawToken.substring(firstDot + 1, secondDot);
        if (payloadSegment.indexOf('.') >= 0) {
            return Optional.empty();
        }
        String signatureSegment = rawToken.substring(secondDot + 1);
        // RFC 7515 requires unpadded Base64url encoding without '=' characters.
        if (headerSegment.indexOf('=') >= 0
                || payloadSegment.indexOf('=') >= 0
                || signatureSegment.indexOf('=') >= 0) {
            return Optional.empty();
        }
        String signingInput = headerSegment + "." + payloadSegment;

        byte[] actualSignature;
        byte[] headerBytes;
        byte[] payloadBytes;
        try {
            actualSignature = Base64.getUrlDecoder().decode(signatureSegment);
            headerBytes = Base64.getUrlDecoder().decode(headerSegment);
            payloadBytes = Base64.getUrlDecoder().decode(payloadSegment);
        } catch (IllegalArgumentException expected) {
            return Optional.empty();
        }

        byte[] expectedSignature = computeHmac(signingInput.getBytes(StandardCharsets.US_ASCII));
        // Constant-time comparison prevents HMAC signature timing side-channels.
        if (!MessageDigest.isEqual(expectedSignature, actualSignature)) {
            return Optional.empty();
        }

        JwtHeader header;
        JwtClaims claims;
        try {
            header = jsonMapper.readValue(headerBytes, JwtHeader.class);
            claims = jsonMapper.readValue(payloadBytes, JwtClaims.class);
        } catch (RuntimeException expected) {
            return Optional.empty();
        }

        if (!isValidHeader(header) || !isValidClaims(claims, expectedType)) {
            return Optional.empty();
        }
        Instant expiresAt = Instant.ofEpochSecond(claims.exp());
        if (!expiresAt.isAfter(Instant.now(clock))) {
            return Optional.empty();
        }
        return Optional.of(claims);
    }

    private boolean isValidHeader(JwtHeader header) {
        if (header == null || !JWT_ALG_HS256.equals(header.alg())) {
            return false;
        }
        return header.typ() == null || JWT_TYP.equalsIgnoreCase(header.typ());
    }

    private boolean isValidClaims(JwtClaims claims, String expectedType) {
        if (claims == null || !jwtIssuer.equals(claims.iss())) {
            return false;
        }
        if (claims.sub() == null || claims.sub().isBlank()
                || claims.role() == null || claims.role().isBlank()
                || claims.jti() == null || claims.jti().isBlank()
                || claims.ver() < 1L) {
            return false;
        }
        if (expectedType != null) {
            return expectedType.equals(claims.type());
        }
        return TOKEN_TYPE_ACCESS.equals(claims.type()) || TOKEN_TYPE_REFRESH.equals(claims.type());
    }

    private IssuedToken sign(JwtClaims claims, Instant expiresAt, String jti) {
        byte[] jsonBytes = jsonMapper.writeValueAsBytes(claims);
        String encodedPayload = Base64.getUrlEncoder().withoutPadding().encodeToString(jsonBytes);
        String signingInput = encodedJwtHeader + "." + encodedPayload;
        byte[] signature = computeHmac(signingInput.getBytes(StandardCharsets.US_ASCII));
        String encodedSignature = Base64.getUrlEncoder().withoutPadding().encodeToString(signature);
        return new IssuedToken(signingInput + "." + encodedSignature, expiresAt, jti);
    }

    private byte[] computeHmac(byte[] data) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(signingKey, HMAC_ALGORITHM));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Unable to compute HMAC-SHA256 token signature", ex);
        }
    }

    private static String resolveRevocationKey(JwtClaims claims, String rawToken) {
        if (claims.jti() != null && !claims.jti().isBlank()) {
            return claims.jti();
        }
        return sha256Hex(rawToken);
    }

    public static String sha256Hex(String value) {
        try {
            byte[] hash = MessageDigest.getInstance(SHA_256)
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable in JVM", ex);
        }
    }

    private static void validateProdSecret(String configuredSecret, Environment environment) {
        if (environment != null && environment.matchesProfiles(PROD_PROFILE)
                && (configuredSecret == null || configuredSecret.trim().length() < SECRET_KEY_BYTES)) {
            throw new IllegalStateException(
                    "HUST_POWER_AUTH_SECRET must be at least 32 characters when prod profile is active."
            );
        }
    }

    private static byte[] initializeKey(String configuredSecret) {
        if (configuredSecret != null && !configuredSecret.isBlank()) {
            try {
                return MessageDigest.getInstance(SHA_256)
                        .digest(configuredSecret.getBytes(StandardCharsets.UTF_8));
            } catch (NoSuchAlgorithmException ex) {
                throw new IllegalStateException("SHA-256 unavailable in JVM", ex);
            }
        }
        byte[] ephemeralKey = new byte[SECRET_KEY_BYTES];
        SECURE_RANDOM.nextBytes(ephemeralKey);
        log.info("Initialized ephemeral 256-bit HMAC signing key for local/demo runtime");
        return ephemeralKey;
    }

    private record JwtHeader(String alg, String typ) {
    }

    private record JwtClaims(
            String iss,
            String sub,
            long iat,
            long exp,
            String jti,
            String role,
            long ver,
            String type,
            String counterCode,
            String studentCode,
            String displayName,
            boolean mustSetPassword,
            long seq,
            String am
    ) {
    }

    public record IssuedToken(String token, Instant expiresAt, String jti) {
        public IssuedToken(String token, Instant expiresAt) {
            this(token, expiresAt, null);
        }
    }

    public record VerifiedToken(
            String subject,
            String role,
            String counterCode,
            String displayName,
            String studentCode,
            Instant expiresAt,
            String jti,
            long tokenVersion,
            String tokenType,
            boolean mustSetPassword,
            String authMethod
    ) {
        public VerifiedToken(
                String subject,
                String role,
                String counterCode,
                String displayName,
                String studentCode,
                Instant expiresAt,
                String jti,
                long tokenVersion,
                String tokenType,
                boolean mustSetPassword
        ) {
            this(
                    subject,
                    role,
                    counterCode,
                    displayName,
                    studentCode,
                    expiresAt,
                    jti,
                    tokenVersion,
                    tokenType,
                    mustSetPassword,
                    null
            );
        }
    }
}
