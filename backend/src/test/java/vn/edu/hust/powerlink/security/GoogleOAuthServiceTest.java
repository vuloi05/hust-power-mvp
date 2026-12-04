package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

class GoogleOAuthServiceTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-01T09:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);
    private static final String TEST_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    private static final String TEST_KID = "test-rsa-key-1";

    @Test
    void verifiesValidRs256GoogleIdTokenAgainstJwksAndRejectsInvalidClaims() throws GeneralSecurityException {
        KeyPairGenerator keyGen = KeyPairGenerator.getInstance("RSA");
        keyGen.initialize(2048);
        KeyPair keyPair = keyGen.generateKeyPair();
        RSAPublicKey publicKey = (RSAPublicKey) keyPair.getPublic();
        RSAPrivateKey privateKey = (RSAPrivateKey) keyPair.getPrivate();

        JsonMapper mapper = JsonMapper.builder().build();
        String jwksJson = mapper.writeValueAsString(Map.of(
                "keys", List.of(Map.of(
                        "kty", "RSA",
                        "alg", "RS256",
                        "use", "sig",
                        "kid", TEST_KID,
                        "n", unsignedBase64Url(publicKey.getModulus()),
                        "e", unsignedBase64Url(publicKey.getPublicExponent())
                ))
        ));

        PowerlinkSecurityProperties props = new PowerlinkSecurityProperties(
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
                "oauth2",
                TEST_CLIENT_ID,
                "test-google-secret",
                "http://localhost:3000/api/v1/auth/google/callback",
                "",
                true,
                true
        );

        TokenService tokenService = new TokenService(props, FIXED_CLOCK, mapper);
        GoogleOAuthService service = new GoogleOAuthService(
                props,
                new MockEnvironment(),
                tokenService,
                mapper,
                FIXED_CLOCK,
                RestClient.builder().build(),
                () -> jwksJson
        );

        assertThat(service.effectiveGoogleMode()).isEqualTo(GoogleOAuthService.MODE_OAUTH2);
        assertThat(service.isGoogleEnabled()).isTrue();

        String validIdToken = signIdToken(
                mapper,
                privateKey,
                TEST_KID,
                buildClaims("https://accounts.google.com", TEST_CLIENT_ID, FIXED_NOW.plusSeconds(600).getEpochSecond(),
                        true, "google-sub-123", "Student.One@sis.hust.edu.vn", "nonce-xyz")
        );

        GoogleOAuthService.GoogleIdentity identity = service.verifyIdToken(validIdToken, "nonce-xyz");
        assertThat(identity.sub()).isEqualTo("google-sub-123");
        assertThat(identity.email()).isEqualTo("student.one@sis.hust.edu.vn");
        assertThat(identity.displayName()).isEqualTo("Nguyen Google");

        // Wrong nonce
        assertThatThrownBy(() -> service.verifyIdToken(validIdToken, "wrong-nonce"))
                .isInstanceOf(InvalidCredentialsException.class);

        // Expired token
        String expiredToken = signIdToken(
                mapper,
                privateKey,
                TEST_KID,
                buildClaims("https://accounts.google.com", TEST_CLIENT_ID, FIXED_NOW.minusSeconds(10).getEpochSecond(),
                        true, "google-sub-123", "student@sis.hust.edu.vn", "nonce-xyz")
        );
        assertThatThrownBy(() -> service.verifyIdToken(expiredToken, null))
                .isInstanceOf(InvalidCredentialsException.class);

        // Wrong audience
        String wrongAudToken = signIdToken(
                mapper,
                privateKey,
                TEST_KID,
                buildClaims("https://accounts.google.com", "other-client", FIXED_NOW.plusSeconds(600).getEpochSecond(),
                        true, "google-sub-123", "student@sis.hust.edu.vn", null)
        );
        assertThatThrownBy(() -> service.verifyIdToken(wrongAudToken, null))
                .isInstanceOf(InvalidCredentialsException.class);

        // Unverified email
        String unverifiedEmailToken = signIdToken(
                mapper,
                privateKey,
                TEST_KID,
                buildClaims("https://accounts.google.com", TEST_CLIENT_ID, FIXED_NOW.plusSeconds(600).getEpochSecond(),
                        false, "google-sub-123", "student@sis.hust.edu.vn", null)
        );
        assertThatThrownBy(() -> service.verifyIdToken(unverifiedEmailToken, null))
                .isInstanceOf(InvalidCredentialsException.class);

        // Tampered signature
        String tamperedToken = validIdToken.substring(0, validIdToken.length() - 3) + "AAA";
        assertThatThrownBy(() -> service.verifyIdToken(tamperedToken, "nonce-xyz"))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    void blocksSandboxModeWhenProdProfileIsActive() {
        JsonMapper mapper = JsonMapper.builder().build();
        PowerlinkSecurityProperties sandboxProps = new PowerlinkSecurityProperties(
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
                "sandbox",
                "",
                "",
                "https://hustpower.example.com/api/v1/auth/google/callback",
                "",
                false,
                true
        );

        MockEnvironment devEnv = new MockEnvironment();
        TokenService devTokens = new TokenService(sandboxProps, FIXED_CLOCK, mapper, devEnv);
        GoogleOAuthService devGoogle = new GoogleOAuthService(
                sandboxProps, devEnv, devTokens, mapper, FIXED_CLOCK, RestClient.builder().build(), () -> "{}"
        );
        assertThat(devGoogle.effectiveGoogleMode()).isEqualTo(GoogleOAuthService.MODE_SANDBOX);
        GoogleOAuthService.GoogleIdentity sandboxIdentity =
                devGoogle.resolveSandboxIdentity("demo@sis.hust.edu.vn", "Demo Student", null);
        assertThat(sandboxIdentity.email()).isEqualTo("demo@sis.hust.edu.vn");

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        TokenService prodTokens = new TokenService(sandboxProps, FIXED_CLOCK, mapper, prodEnv);
        GoogleOAuthService prodGoogle = new GoogleOAuthService(
                sandboxProps, prodEnv, prodTokens, mapper, FIXED_CLOCK, RestClient.builder().build(), () -> "{}"
        );
        assertThat(prodGoogle.effectiveGoogleMode()).isEqualTo(GoogleOAuthService.MODE_DISABLED);
        assertThat(prodGoogle.isGoogleEnabled()).isFalse();
        assertThatThrownBy(() -> prodGoogle.resolveSandboxIdentity("demo@sis.hust.edu.vn", "Demo Student", null))
                .isInstanceOf(ForbiddenScopeException.class);
    }

    @Test
    void rejectsVerifyIdTokenWhenGoogleModeIsDisabledEvenWithConfiguredClientIdAndTruncatesLongProfileFields()
            throws GeneralSecurityException {
        KeyPairGenerator keyGen = KeyPairGenerator.getInstance("RSA");
        keyGen.initialize(2048);
        KeyPair keyPair = keyGen.generateKeyPair();
        RSAPublicKey publicKey = (RSAPublicKey) keyPair.getPublic();
        RSAPrivateKey privateKey = (RSAPrivateKey) keyPair.getPrivate();

        JsonMapper mapper = JsonMapper.builder().build();
        String jwksJson = mapper.writeValueAsString(Map.of(
                "keys", List.of(Map.of(
                        "kty", "RSA",
                        "alg", "RS256",
                        "use", "sig",
                        "kid", TEST_KID,
                        "n", unsignedBase64Url(publicKey.getModulus()),
                        "e", unsignedBase64Url(publicKey.getPublicExponent())
                ))
        ));

        PowerlinkSecurityProperties disabledProps = new PowerlinkSecurityProperties(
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
                "disabled",
                TEST_CLIENT_ID,
                "test-google-secret",
                "http://localhost:3000/api/v1/auth/google/callback",
                "",
                true,
                true
        );

        TokenService disabledTokens = new TokenService(disabledProps, FIXED_CLOCK, mapper);
        GoogleOAuthService disabledService = new GoogleOAuthService(
                disabledProps,
                new MockEnvironment(),
                disabledTokens,
                mapper,
                FIXED_CLOCK,
                RestClient.builder().build(),
                () -> jwksJson
        );
        assertThat(disabledService.effectiveGoogleMode()).isEqualTo(GoogleOAuthService.MODE_DISABLED);

        Map<String, Object> longClaims = buildClaims(
                "https://accounts.google.com",
                TEST_CLIENT_ID,
                FIXED_NOW.plusSeconds(600).getEpochSecond(),
                true,
                "google-sub-long",
                "long.profile@sis.hust.edu.vn",
                null
        );
        longClaims.put("name", "N".repeat(150));
        longClaims.put("picture", "https://lh3.googleusercontent.com/" + "a".repeat(600));
        String longToken = signIdToken(mapper, privateKey, TEST_KID, longClaims);

        assertThatThrownBy(() -> disabledService.verifyIdToken(longToken, null))
                .isInstanceOf(ForbiddenScopeException.class);

        PowerlinkSecurityProperties oauth2Props = new PowerlinkSecurityProperties(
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
                "oauth2",
                TEST_CLIENT_ID,
                "test-google-secret",
                "http://localhost:3000/api/v1/auth/google/callback",
                "",
                true,
                true
        );
        GoogleOAuthService oauth2Service = new GoogleOAuthService(
                oauth2Props,
                new MockEnvironment(),
                new TokenService(oauth2Props, FIXED_CLOCK, mapper),
                mapper,
                FIXED_CLOCK,
                RestClient.builder().build(),
                () -> jwksJson
        );
        GoogleOAuthService.GoogleIdentity truncated = oauth2Service.verifyIdToken(longToken, null);
        assertThat(truncated.displayName()).hasSize(120);
        assertThat(truncated.avatarUrl()).hasSize(500);
    }

    @Test
    void enforces60sCooldownOnUnknownKidJwksRefreshesAndSupportsAuthRedirectValidation()
            throws GeneralSecurityException {
        KeyPairGenerator keyGen = KeyPairGenerator.getInstance("RSA");
        keyGen.initialize(2048);
        KeyPair keyPair = keyGen.generateKeyPair();
        RSAPublicKey publicKey = (RSAPublicKey) keyPair.getPublic();
        RSAPrivateKey privateKey = (RSAPrivateKey) keyPair.getPrivate();

        JsonMapper mapper = JsonMapper.builder().build();
        String jwksJson = mapper.writeValueAsString(Map.of(
                "keys", List.of(Map.of(
                        "kty", "RSA",
                        "alg", "RS256",
                        "use", "sig",
                        "kid", TEST_KID,
                        "n", unsignedBase64Url(publicKey.getModulus()),
                        "e", unsignedBase64Url(publicKey.getPublicExponent())
                ))
        ));

        PowerlinkSecurityProperties oauth2Props = new PowerlinkSecurityProperties(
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
                "oauth2",
                TEST_CLIENT_ID,
                "test-google-secret",
                "http://localhost:3000/api/v1/auth/google/callback",
                "",
                true,
                true
        );

        MutableClock mutableClock = new MutableClock(FIXED_NOW);
        AtomicInteger fetchCount = new AtomicInteger();
        GoogleOAuthService service = new GoogleOAuthService(
                oauth2Props,
                new MockEnvironment(),
                new TokenService(oauth2Props, mutableClock, mapper),
                mapper,
                mutableClock,
                RestClient.builder().build(),
                () -> {
                    fetchCount.incrementAndGet();
                    return jwksJson;
                }
        );

        String unknownKidToken = signIdToken(
                mapper,
                privateKey,
                "unknown-kid",
                buildClaims("https://accounts.google.com", TEST_CLIENT_ID, FIXED_NOW.plusSeconds(600).getEpochSecond(),
                        true, "sub-1", "a@sis.hust.edu.vn", null)
        );

        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> service.verifyIdToken(unknownKidToken, null))
                    .isInstanceOf(InvalidCredentialsException.class);
        }
        assertThat(fetchCount.get()).isEqualTo(1);

        // Once 60s cooldown elapses, an unknown kid triggers exactly one new JWKS fetch.
        mutableClock.setInstant(FIXED_NOW.plusSeconds(61L));
        assertThatThrownBy(() -> service.verifyIdToken(unknownKidToken, null))
                .isInstanceOf(InvalidCredentialsException.class);
        assertThat(fetchCount.get()).isEqualTo(2);

        GoogleOAuthService.AuthorizationRedirect redirect = service.createAuthorizationRedirect();
        assertThat(redirect.authorizationUrl()).startsWith("https://accounts.google.com/o/oauth2/v2/auth");
        assertThat(redirect.authorizationUrl()).contains("client_id=" + TEST_CLIENT_ID);
        assertThat(redirect.signedStateCookie()).isNotBlank();

        assertThatThrownBy(() -> service.verifyAuthorizationCallback(
                null, "state", "access_denied", redirect.signedStateCookie()))
                .isInstanceOf(InvalidCredentialsException.class);
        assertThatThrownBy(() -> service.verifyAuthorizationCallback(
                "code", "wrong-state", null, redirect.signedStateCookie()))
                .isInstanceOf(InvalidCredentialsException.class);
        assertThatThrownBy(() -> service.verifyAuthorizationCallback(
                "code", "state", null, null))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    private static final class MutableClock extends Clock {

        private Instant current;

        private MutableClock(Instant initial) {
            this.current = initial;
        }

        private void setInstant(Instant instant) {
            this.current = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }
    }

    private static Map<String, Object> buildClaims(
            String iss,
            String aud,
            long exp,
            boolean emailVerified,
            String sub,
            String email,
            String nonce
    ) {
        Map<String, Object> claims = new ConcurrentHashMap<>();
        claims.put("iss", iss);
        claims.put("aud", aud);
        claims.put("exp", exp);
        claims.put("iat", FIXED_NOW.getEpochSecond());
        claims.put("email_verified", emailVerified);
        claims.put("sub", sub);
        claims.put("email", email);
        claims.put("name", "Nguyen Google");
        if (nonce != null) {
            claims.put("nonce", nonce);
        }
        return claims;
    }

    private static String signIdToken(
            JsonMapper mapper,
            RSAPrivateKey privateKey,
            String kid,
            Map<String, Object> claims
    ) throws GeneralSecurityException {
        String headerJson = mapper.writeValueAsString(Map.of("alg", "RS256", "typ", "JWT", "kid", kid));
        String claimsJson = mapper.writeValueAsString(claims);
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        String signingInput = encoder.encodeToString(headerJson.getBytes(StandardCharsets.UTF_8))
                + "."
                + encoder.encodeToString(claimsJson.getBytes(StandardCharsets.UTF_8));
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(privateKey);
        signature.update(signingInput.getBytes(StandardCharsets.US_ASCII));
        String sigSegment = encoder.encodeToString(signature.sign());
        return signingInput + "." + sigSegment;
    }

    private static String unsignedBase64Url(BigInteger value) {
        byte[] raw = value.toByteArray();
        if (raw.length > 1 && raw[0] == 0) {
            byte[] stripped = new byte[raw.length - 1];
            System.arraycopy(raw, 1, stripped, 0, stripped.length);
            raw = stripped;
        }
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    }
}
