package vn.edu.hust.powerlink.security;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.math.BigInteger;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

@Service
public class GoogleOAuthService {

    public static final String MODE_OAUTH2 = "oauth2";
    public static final String MODE_SANDBOX = "sandbox";
    public static final String MODE_DISABLED = "disabled";
    public static final String OAUTH_STATE_COOKIE = "HUST_POWER_OAUTH_STATE";
    public static final long OAUTH_STATE_TTL_SECONDS = 300L;

    private static final String GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
    private static final String GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
    private static final String GOOGLE_JWKS_ENDPOINT = "https://www.googleapis.com/oauth2/v3/certs";
    private static final Set<String> VALID_ISSUERS = Set.of(
            "https://accounts.google.com",
            "accounts.google.com"
    );
    private static final String JWKS_CACHE_KEY = "google-jwks";
    private static final String PROD_PROFILE = "prod";
    private static final String CLAIM_EMAIL = "email";
    private static final String CLAIM_NAME = "name";
    private static final String CLAIM_SUB = "sub";
    private static final String CLAIM_KID = "kid";
    private static final String CLAIM_NONCE = "nonce";
    private static final String FIELD_SANDBOX_EMAIL = "sandboxEmail";
    private static final String KEY_TYPE_RSA = "RSA";
    private static final String SIG_ALG_RS256 = "RS256";
    private static final String JCA_SHA256_RSA = "SHA256withRSA";
    private static final int STATE_BYTES = 24;
    private static final int MAX_DISPLAY_NAME_LENGTH = 120;
    private static final int MAX_EMAIL_LENGTH = 160;
    private static final int MAX_GOOGLE_SUB_LENGTH = 128;
    private static final int MAX_AVATAR_URL_LENGTH = 500;
    private static final long CONNECT_TIMEOUT_SECONDS = 5L;
    private static final long READ_TIMEOUT_SECONDS = 5L;
    private static final Duration JWKS_REFRESH_COOLDOWN = Duration.ofSeconds(60L);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final PowerlinkSecurityProperties properties;
    private final Environment environment;
    private final TokenService tokenService;
    private final JsonMapper jsonMapper;
    private final Clock clock;
    private final RestClient restClient;
    private final JwksFetcher jwksFetcher;
    private final Cache<String, Map<String, RSAPublicKey>> jwksCache;
    private final ReentrantLock jwksRefreshLock = new ReentrantLock();
    private final AtomicReference<Instant> lastJwksRefreshAt = new AtomicReference<>();

    @Autowired
    public GoogleOAuthService(
            PowerlinkSecurityProperties properties,
            Environment environment,
            TokenService tokenService,
            JsonMapper jsonMapper,
            Clock clock
    ) {
        this(properties, environment, tokenService, jsonMapper, clock, createDefaultRestClient(), null);
    }

    GoogleOAuthService(
            PowerlinkSecurityProperties properties,
            Environment environment,
            TokenService tokenService,
            JsonMapper jsonMapper,
            Clock clock,
            RestClient restClient,
            JwksFetcher jwksFetcher
    ) {
        this.properties = properties;
        this.environment = environment;
        this.tokenService = tokenService;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
        this.restClient = restClient;
        this.jwksFetcher = jwksFetcher != null ? jwksFetcher : this::fetchJwksFromGoogle;
        this.jwksCache = Caffeine.newBuilder()
                .maximumSize(4L)
                .expireAfterWrite(Duration.ofHours(1L))
                .build();
    }

    public boolean isProdProfileActive() {
        return environment != null && environment.matchesProfiles(PROD_PROFILE);
    }

    public String effectiveGoogleMode() {
        String configured = properties.googleMode() == null
                ? ""
                : properties.googleMode().trim().toLowerCase(Locale.ROOT);
        boolean hasCredentials = isNotBlank(properties.googleClientId())
                && isNotBlank(properties.googleClientSecret());

        if (isProdProfileActive()) {
            if (MODE_DISABLED.equals(configured) || !hasCredentials) {
                return MODE_DISABLED;
            }
            return MODE_OAUTH2;
        }
        if (MODE_DISABLED.equals(configured)) {
            return MODE_DISABLED;
        }
        if (MODE_OAUTH2.equals(configured)) {
            return hasCredentials ? MODE_OAUTH2 : MODE_DISABLED;
        }
        if (MODE_SANDBOX.equals(configured)) {
            return MODE_SANDBOX;
        }
        return hasCredentials ? MODE_OAUTH2 : MODE_DISABLED;
    }

    public boolean isGoogleEnabled() {
        return !MODE_DISABLED.equals(effectiveGoogleMode());
    }

    public AuthorizationRedirect createAuthorizationRedirect() {
        if (!MODE_OAUTH2.equals(effectiveGoogleMode())) {
            throw new ForbiddenScopeException("Google OAuth2 redirect flow is not configured.");
        }
        String clientId = requireText(properties.googleClientId(), "googleClientId");
        String redirectUri = requireText(properties.googleRedirectUri(), "googleRedirectUri");
        String state = randomUrlSafeToken();
        String nonce = randomUrlSafeToken();
        long expiresEpoch = Instant.now(clock).plusSeconds(OAUTH_STATE_TTL_SECONDS).getEpochSecond();
        String payload = state + "|" + nonce + "|" + expiresEpoch;
        String signedStateCookie = payload + "." + tokenService.signHmacPayload(payload);

        String authUrl = UriComponentsBuilder.fromUriString(GOOGLE_AUTH_ENDPOINT)
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .queryParam("response_type", "code")
                .queryParam("scope", "openid email profile")
                .queryParam("state", state)
                .queryParam(CLAIM_NONCE, nonce)
                .queryParam("prompt", "select_account")
                .build()
                .encode(StandardCharsets.UTF_8)
                .toUriString();

        return new AuthorizationRedirect(authUrl, signedStateCookie);
    }

    public GoogleIdentity verifyAuthorizationCallback(
            String code,
            String state,
            String oauthError,
            String stateCookieValue
    ) {
        if (!MODE_OAUTH2.equals(effectiveGoogleMode())) {
            throw new ForbiddenScopeException("Google OAuth2 callback is disabled.");
        }
        if (isNotBlank(oauthError)) {
            throw new InvalidCredentialsException("Google authorization denied: " + oauthError);
        }
        if (!isNotBlank(code) || !isNotBlank(state) || !isNotBlank(stateCookieValue)) {
            throw new InvalidCredentialsException("Missing OAuth2 callback parameters or state cookie.");
        }

        StateParts verifiedState = verifySignedStateCookie(stateCookieValue, state);
        String idToken = exchangeCodeForIdToken(code.trim());
        return verifyIdToken(idToken, verifiedState.nonce());
    }

    public GoogleIdentity verifyIdToken(String idToken, String expectedNonce) {
        if (MODE_DISABLED.equals(effectiveGoogleMode())) {
            throw new ForbiddenScopeException("Google Sign-In is disabled in this environment.");
        }
        InputGuards.rejectNullBytes("idToken", idToken);
        String clientId = properties.googleClientId();
        if (!isNotBlank(clientId)) {
            throw new ForbiddenScopeException("Google OAuth2 Client ID is not configured.");
        }
        if (!isNotBlank(idToken)) {
            throw new BadRequestException(
                    "Google idToken must not be blank.",
                    List.of(new FieldViolation("idToken", "must not be blank"))
            );
        }

        String trimmed = idToken.trim();
        int firstDot = trimmed.indexOf('.');
        int secondDot = trimmed.lastIndexOf('.');
        if (firstDot <= 0 || secondDot <= firstDot + 1 || secondDot >= trimmed.length() - 1) {
            throw new InvalidCredentialsException("Malformed Google ID token.");
        }
        String headerSeg = trimmed.substring(0, firstDot);
        String payloadSeg = trimmed.substring(firstDot + 1, secondDot);
        if (payloadSeg.indexOf('.') >= 0) {
            throw new InvalidCredentialsException("Malformed Google ID token.");
        }
        String sigSeg = trimmed.substring(secondDot + 1);

        JsonNode header;
        JsonNode claims;
        byte[] sigBytes;
        try {
            header = jsonMapper.readTree(Base64.getUrlDecoder().decode(headerSeg));
            claims = jsonMapper.readTree(Base64.getUrlDecoder().decode(payloadSeg));
            sigBytes = Base64.getUrlDecoder().decode(sigSeg);
        } catch (RuntimeException ex) {
            throw invalidCredentials("Unable to decode Google ID token.", ex);
        }

        String alg = header.path("alg").asString("");
        String kid = header.path(CLAIM_KID).asString("");
        if (!SIG_ALG_RS256.equals(alg) || !isNotBlank(kid)) {
            throw new InvalidCredentialsException("Unsupported Google ID token signature algorithm.");
        }

        RSAPublicKey publicKey = resolveKey(kid);
        byte[] signingInput = (headerSeg + "." + payloadSeg).getBytes(StandardCharsets.US_ASCII);
        if (!verifyRs256Signature(publicKey, signingInput, sigBytes)) {
            throw new InvalidCredentialsException("Invalid Google ID token signature.");
        }

        validateGoogleClaims(claims, clientId.trim(), expectedNonce);

        String sub = claims.path(CLAIM_SUB).asString("").trim();
        String email = claims.path(CLAIM_EMAIL).asString("").trim().toLowerCase(Locale.ROOT);
        InputGuards.rejectNullBytes(CLAIM_SUB, sub);
        InputGuards.rejectNullBytes(CLAIM_EMAIL, email);
        if (sub.length() > MAX_GOOGLE_SUB_LENGTH || email.length() > MAX_EMAIL_LENGTH) {
            throw new InvalidCredentialsException("Google ID token subject or email exceeds allowed length.");
        }
        String displayName = claims.path(CLAIM_NAME).asString("").trim();
        InputGuards.rejectNullBytes(CLAIM_NAME, displayName);
        if (displayName.isEmpty()) {
            displayName = deriveDisplayNameFromEmail(email);
        }
        displayName = truncate(displayName, MAX_DISPLAY_NAME_LENGTH);
        String picture = truncate(claims.path("picture").asString(null), MAX_AVATAR_URL_LENGTH);
        InputGuards.rejectNullBytes("picture", picture);
        return new GoogleIdentity(sub, email, displayName, picture);
    }

    public GoogleIdentity resolveSandboxIdentity(String sandboxEmail, String sandboxName, String sandboxSub) {
        if (isProdProfileActive() || !MODE_SANDBOX.equals(effectiveGoogleMode())) {
            throw new ForbiddenScopeException("Google sandbox sign-in is disabled in this environment.");
        }
        InputGuards.rejectNullBytes(FIELD_SANDBOX_EMAIL, sandboxEmail);
        InputGuards.rejectNullBytes("sandboxName", sandboxName);
        InputGuards.rejectNullBytes("sandboxSub", sandboxSub);
        if (!isNotBlank(sandboxEmail)) {
            throw new BadRequestException(
                    "sandboxEmail or idToken is required.",
                    List.of(new FieldViolation(FIELD_SANDBOX_EMAIL, "must not be blank"))
            );
        }
        String normalizedEmail = sandboxEmail.trim().toLowerCase(Locale.ROOT);
        if (!normalizedEmail.contains("@") || normalizedEmail.startsWith("@") || normalizedEmail.endsWith("@")) {
            throw new BadRequestException(
                    "Invalid sandboxEmail format.",
                    List.of(new FieldViolation(FIELD_SANDBOX_EMAIL, "must be a valid email address"))
            );
        }
        if (normalizedEmail.length() > MAX_EMAIL_LENGTH) {
            throw new BadRequestException(
                    "sandboxEmail must not exceed 160 characters.",
                    List.of(new FieldViolation(FIELD_SANDBOX_EMAIL, "size must be between 0 and 160"))
            );
        }
        String resolvedSub = isNotBlank(sandboxSub)
                ? truncate(sandboxSub.trim(), MAX_GOOGLE_SUB_LENGTH)
                : "sandbox-" + TokenService.sha256Hex(normalizedEmail).substring(0, 24);
        String resolvedName = isNotBlank(sandboxName)
                ? truncate(sandboxName.trim(), MAX_DISPLAY_NAME_LENGTH)
                : truncate(deriveDisplayNameFromEmail(normalizedEmail), MAX_DISPLAY_NAME_LENGTH);
        return new GoogleIdentity(resolvedSub, normalizedEmail, resolvedName, null);
    }

    public String buildErrorRedirectUrl(String code) {
        String base = properties.effectivePublicUrl();
        String normalizedBase = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        String encoded = URLEncoder.encode(code, StandardCharsets.UTF_8);
        return normalizedBase + "/login?oauth=error&reason=" + encoded;
    }

    public String buildSuccessRedirectUrl(boolean mustSetPassword) {
        String base = properties.effectivePublicUrl();
        String normalizedBase = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        return normalizedBase + "/login?oauth=success&mustSetPassword=" + mustSetPassword;
    }

    private StateParts verifySignedStateCookie(String cookieValue, String returnedState) {
        int dotIdx = cookieValue.lastIndexOf('.');
        if (dotIdx <= 0 || dotIdx >= cookieValue.length() - 1) {
            throw new InvalidCredentialsException("Invalid OAuth2 state cookie.");
        }
        String payload = cookieValue.substring(0, dotIdx);
        String signature = cookieValue.substring(dotIdx + 1);
        if (!tokenService.verifyHmacPayload(payload, signature)) {
            throw new InvalidCredentialsException("Invalid OAuth2 state signature.");
        }
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 3) {
            throw new InvalidCredentialsException("Malformed OAuth2 state payload.");
        }
        String expectedState = parts[0];
        String nonce = parts[1];
        long expEpoch;
        try {
            expEpoch = Long.parseLong(parts[2]);
        } catch (NumberFormatException ex) {
            throw invalidCredentials("Invalid OAuth2 state expiration.", ex);
        }
        if (!expectedState.equals(returnedState)
                || !Instant.ofEpochSecond(expEpoch).isAfter(Instant.now(clock))) {
            throw new InvalidCredentialsException("OAuth2 state mismatch or expired.");
        }
        return new StateParts(expectedState, nonce);
    }

    private String exchangeCodeForIdToken(String code) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("code", code);
        form.add("client_id", properties.googleClientId().trim());
        form.add("client_secret", properties.googleClientSecret().trim());
        form.add("redirect_uri", requireText(properties.googleRedirectUri(), "googleRedirectUri"));
        form.add("grant_type", "authorization_code");

        String responseBody;
        try {
            responseBody = restClient.post()
                    .uri(URI.create(GOOGLE_TOKEN_ENDPOINT))
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(String.class);
        } catch (RuntimeException ex) {
            throw invalidCredentials("Failed to exchange Google OAuth2 authorization code.", ex);
        }
        if (!isNotBlank(responseBody)) {
            throw new InvalidCredentialsException("Empty token response from Google OAuth2.");
        }
        JsonNode tokenJson = jsonMapper.readTree(responseBody);
        String idToken = tokenJson.path("id_token").asString("");
        if (!isNotBlank(idToken)) {
            throw new InvalidCredentialsException("Google OAuth2 response did not include an id_token.");
        }
        return idToken;
    }

    private void validateGoogleClaims(JsonNode claims, String clientId, String expectedNonce) {
        String iss = claims.path("iss").asString("");
        if (!VALID_ISSUERS.contains(iss)) {
            throw new InvalidCredentialsException("Invalid Google ID token issuer.");
        }
        JsonNode audNode = claims.path("aud");
        boolean audMatches = audNode.isString() && clientId.equals(audNode.asString());
        if (!audMatches) {
            throw new InvalidCredentialsException("Google ID token audience mismatch.");
        }
        long expEpoch = claims.path("exp").asLong(0L);
        if (expEpoch <= 0L || !Instant.ofEpochSecond(expEpoch).isAfter(Instant.now(clock))) {
            throw new InvalidCredentialsException("Google ID token has expired.");
        }
        if (!claims.path("email_verified").asBoolean(false)) {
            throw new InvalidCredentialsException("Google account email is not verified.");
        }
        String sub = claims.path(CLAIM_SUB).asString("");
        String email = claims.path(CLAIM_EMAIL).asString("");
        if (!isNotBlank(sub) || !isNotBlank(email)) {
            throw new InvalidCredentialsException("Google ID token missing subject or email.");
        }
        if (isNotBlank(expectedNonce)) {
            String tokenNonce = claims.path(CLAIM_NONCE).asString("");
            if (!expectedNonce.equals(tokenNonce)) {
                throw new InvalidCredentialsException("Google ID token nonce mismatch.");
            }
        }
    }

    private RSAPublicKey resolveKey(String kid) {
        Map<String, RSAPublicKey> keys = jwksCache.getIfPresent(JWKS_CACHE_KEY);
        if (keys == null || !keys.containsKey(kid)) {
            jwksRefreshLock.lock();
            try {
                keys = jwksCache.getIfPresent(JWKS_CACHE_KEY);
                if (keys == null || !keys.containsKey(kid)) {
                    Instant now = Instant.now(clock);
                    Instant lastRefresh = lastJwksRefreshAt.get();
                    if (lastRefresh != null
                            && !now.isBefore(lastRefresh)
                            && Duration.between(lastRefresh, now).compareTo(JWKS_REFRESH_COOLDOWN) < 0) {
                        throw new InvalidCredentialsException("Unknown Google JWKS key id.");
                    }
                    // Record refresh attempt before outbound call to rate-limit unknown-kid JWKS floods.
                    lastJwksRefreshAt.set(now);
                    keys = parseJwks(jwksFetcher.fetchJwksJson());
                    jwksCache.put(JWKS_CACHE_KEY, keys);
                }
            } finally {
                jwksRefreshLock.unlock();
            }
        }
        RSAPublicKey key = keys.get(kid);
        if (key == null) {
            throw new InvalidCredentialsException("Unknown Google JWKS key id.");
        }
        return key;
    }

    private Map<String, RSAPublicKey> parseJwks(String jwksJson) {
        if (!isNotBlank(jwksJson)) {
            throw new InvalidCredentialsException("Empty Google JWKS response.");
        }
        JsonNode root = jsonMapper.readTree(jwksJson);
        JsonNode keysArray = root.path("keys");
        if (!keysArray.isArray()) {
            throw new InvalidCredentialsException("Invalid Google JWKS payload.");
        }
        Map<String, RSAPublicKey> parsed = new ConcurrentHashMap<>();
        for (JsonNode item : keysArray) {
            String kty = item.path("kty").asString("");
            String kid = item.path(CLAIM_KID).asString("");
            String n = item.path("n").asString("");
            String e = item.path("e").asString("");
            if (KEY_TYPE_RSA.equals(kty) && isNotBlank(kid) && isNotBlank(n) && isNotBlank(e)) {
                parsed.put(kid, buildRsaPublicKey(n, e));
            }
        }
        return Map.copyOf(parsed);
    }

    private static RSAPublicKey buildRsaPublicKey(String modulusB64, String exponentB64) {
        try {
            byte[] nBytes = Base64.getUrlDecoder().decode(modulusB64);
            byte[] eBytes = Base64.getUrlDecoder().decode(exponentB64);
            BigInteger modulus = new BigInteger(1, nBytes);
            BigInteger exponent = new BigInteger(1, eBytes);
            PublicKey publicKey = KeyFactory.getInstance(KEY_TYPE_RSA)
                    .generatePublic(new RSAPublicKeySpec(modulus, exponent));
            if (publicKey instanceof RSAPublicKey rsaKey) {
                return rsaKey;
            }
            throw new IllegalStateException("Expected RSAPublicKey instance");
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            throw invalidCredentials("Invalid RSA JWK parameters.", ex);
        }
    }

    private static boolean verifyRs256Signature(RSAPublicKey publicKey, byte[] signingInput, byte[] signatureBytes) {
        try {
            Signature signature = Signature.getInstance(JCA_SHA256_RSA);
            signature.initVerify(publicKey);
            signature.update(signingInput);
            return signature.verify(signatureBytes);
        } catch (GeneralSecurityException ex) {
            return false;
        }
    }

    private String fetchJwksFromGoogle() {
        try {
            return restClient.get()
                    .uri(URI.create(GOOGLE_JWKS_ENDPOINT))
                    .retrieve()
                    .body(String.class);
        } catch (RuntimeException ex) {
            throw invalidCredentials("Unable to retrieve Google JWKS keys.", ex);
        }
    }

    private static RestClient createDefaultRestClient() {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(CONNECT_TIMEOUT_SECONDS));
        requestFactory.setReadTimeout(Duration.ofSeconds(READ_TIMEOUT_SECONDS));
        return RestClient.builder()
                .requestFactory(requestFactory)
                .build();
    }

    private static InvalidCredentialsException invalidCredentials(String message, Throwable cause) {
        InvalidCredentialsException exception = new InvalidCredentialsException(message);
        exception.initCause(cause);
        return exception;
    }

    private static String randomUrlSafeToken() {
        byte[] bytes = new byte[STATE_BYTES];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String deriveDisplayNameFromEmail(String email) {
        int atIdx = email.indexOf('@');
        if (atIdx > 0) {
            return email.substring(0, atIdx);
        }
        return email;
    }

    private static String requireText(String value, String fieldName) {
        if (!isNotBlank(value)) {
            throw new BadRequestException(
                    fieldName + " must not be blank.",
                    List.of(new FieldViolation(fieldName, "must not be blank"))
            );
        }
        return value.trim();
    }

    private static boolean isNotBlank(String value) {
        return value != null && !value.isBlank();
    }

    private static String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    @FunctionalInterface
    interface JwksFetcher {
        String fetchJwksJson();
    }

    private record StateParts(String state, String nonce) {
    }

    public record AuthorizationRedirect(String authorizationUrl, String signedStateCookie) {
    }

    public record GoogleIdentity(String sub, String email, String displayName, String avatarUrl) {
    }
}
