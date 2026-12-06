package vn.edu.hust.powerlink.security;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import tools.jackson.databind.json.JsonMapper;

public final class TestJwtHelper {

    private static final long DEFAULT_TTL_SECONDS = 14_400L;

    private TestJwtHelper() {
    }

    public static String forgeLegacyStudentSessionJwt(
            TokenService tokenService,
            Clock clock,
            JsonMapper jsonMapper,
            String subject
    ) {
        return forgeLegacyStudentSessionJwt(tokenService, clock, jsonMapper, subject, 1L);
    }

    public static String forgeLegacyStudentSessionJwt(
            TokenService tokenService,
            Clock clock,
            JsonMapper jsonMapper,
            String subject,
            long tokenVersion
    ) {
        Instant now = Instant.now(clock);
        Instant expiresAt = now.plusSeconds(DEFAULT_TTL_SECONDS);
        String headerSeg = base64Url(jsonMapper.writeValueAsBytes(new JwtHeader("HS256", "JWT")));
        String payloadSeg = base64Url(jsonMapper.writeValueAsBytes(new JwtClaims(
                "hust-power",
                subject,
                now.getEpochSecond(),
                expiresAt.getEpochSecond(),
                UUID.randomUUID().toString(),
                TokenService.ROLE_STUDENT,
                Math.max(1L, tokenVersion),
                TokenService.TOKEN_TYPE_ACCESS,
                null,
                subject,
                subject,
                false,
                1L,
                TokenService.AUTH_METHOD_STUDENT_SESSION
        )));
        String signingInput = headerSeg + "." + payloadSeg;
        String sigSeg = tokenService.signHmacPayload(signingInput);
        return signingInput + "." + sigSeg;
    }

    private static String base64Url(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String decodeUtf8(String segment) {
        return new String(Base64.getUrlDecoder().decode(segment), StandardCharsets.UTF_8);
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
}
