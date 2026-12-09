package vn.edu.hust.powerlink.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.ServiceUnavailableException;
import vn.edu.hust.powerlink.config.PowerlinkCloudinaryProperties;

@Service
public class CloudinaryAvatarService {

    private static final Logger log = LoggerFactory.getLogger(CloudinaryAvatarService.class);
    private static final String AVATAR_TRANSFORMATION = "c_fill,g_auto,w_256,h_256";
    private static final String UPLOAD_PATH_MARKER = "/image/upload/";
    private static final String DELIVERY_OPTIMIZATION_SEGMENT = "f_auto,q_auto/";
    private static final String CODE_NOT_CONFIGURED = "MEDIA_UPLOAD_NOT_CONFIGURED";
    private static final String CODE_UPLOAD_FAILED = "MEDIA_UPLOAD_FAILED";
    private static final String PARAM_TRUE = "true";
    private static final String PARAM_PUBLIC_ID = "public_id";
    private static final String PARAM_INVALIDATE = "invalidate";
    private static final String PARAM_TIMESTAMP = "timestamp";
    private static final long CONNECT_TIMEOUT_SECONDS = 5L;
    private static final long READ_TIMEOUT_SECONDS = 15L;

    private final PowerlinkCloudinaryProperties properties;
    private final Environment environment;
    private final JsonMapper jsonMapper;
    private final Clock clock;
    private final RestClient restClient;

    @Autowired
    public CloudinaryAvatarService(
            PowerlinkCloudinaryProperties properties,
            Environment environment,
            JsonMapper jsonMapper,
            Clock clock
    ) {
        this(properties, environment, jsonMapper, clock, createDefaultRestClient());
    }

    CloudinaryAvatarService(
            PowerlinkCloudinaryProperties properties,
            Environment environment,
            JsonMapper jsonMapper,
            Clock clock,
            RestClient restClient
    ) {
        this.properties = properties;
        this.environment = environment;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
        this.restClient = restClient;
    }

    public boolean isConfigured() {
        return properties.isConfigured();
    }

    public UploadResult uploadAvatar(long userId, AvatarImageValidator.ValidatedAvatar avatar) {
        if (!properties.isConfigured()) {
            throw new ServiceUnavailableException(CODE_NOT_CONFIGURED, "Avatar upload is not configured.");
        }
        String folder = properties.resolveFolder(environment);
        String publicId = "user_" + userId;
        String timestamp = Long.toString(Instant.now(clock).getEpochSecond());

        TreeMap<String, String> signedParams = new TreeMap<>();
        signedParams.put("folder", folder);
        signedParams.put(PARAM_INVALIDATE, PARAM_TRUE);
        signedParams.put("overwrite", PARAM_TRUE);
        signedParams.put(PARAM_PUBLIC_ID, publicId);
        signedParams.put(PARAM_TIMESTAMP, timestamp);
        signedParams.put("transformation", AVATAR_TRANSFORMATION);
        String signature = computeSha1Signature(signedParams, properties.effectiveApiSecret());

        String filename = publicId + "." + avatar.extension();
        MultiValueMap<String, Object> multipartBody = new LinkedMultiValueMap<>();
        multipartBody.add("file", new NamedByteArrayResource(avatar.bytes(), filename));
        multipartBody.add("api_key", properties.effectiveApiKey());
        multipartBody.add(PARAM_TIMESTAMP, timestamp);
        multipartBody.add("signature", signature);
        multipartBody.add("folder", folder);
        multipartBody.add(PARAM_PUBLIC_ID, publicId);
        multipartBody.add("overwrite", PARAM_TRUE);
        multipartBody.add(PARAM_INVALIDATE, PARAM_TRUE);
        multipartBody.add("transformation", AVATAR_TRANSFORMATION);

        String endpoint = properties.effectiveUploadBaseUrl() + "/" + properties.effectiveCloudName()
                + "/image/upload";
        try {
            String responseBody = restClient.post()
                    .uri(endpoint)
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(multipartBody)
                    .retrieve()
                    .body(String.class);
            JsonNode root = jsonMapper.readTree(responseBody);
            String secureUrl = root.path("secure_url").asString("").trim();
            String returnedPublicId = root.path(PARAM_PUBLIC_ID).asString("").trim();
            if (secureUrl.isEmpty() || returnedPublicId.isEmpty()) {
                throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar upload returned empty URL.");
            }
            return new UploadResult(toOptimizedDeliveryUrl(secureUrl), returnedPublicId);
        } catch (ServiceUnavailableException ex) {
            throw ex;
        } catch (RestClientResponseException ex) {
            log.warn("Cloudinary avatar upload failed userId={} status={}", userId, ex.getStatusCode().value());
            throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar upload failed.", ex);
        } catch (RuntimeException ex) {
            log.warn("Cloudinary avatar upload failed userId={} type={}", userId, ex.getClass().getSimpleName());
            throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar upload failed.", ex);
        }
    }

    public void destroyAsset(String publicId) {
        if (publicId == null || publicId.isBlank() || !properties.isConfigured()) {
            return;
        }
        String timestamp = Long.toString(Instant.now(clock).getEpochSecond());
        TreeMap<String, String> signedParams = new TreeMap<>();
        signedParams.put(PARAM_INVALIDATE, PARAM_TRUE);
        signedParams.put(PARAM_PUBLIC_ID, publicId);
        signedParams.put(PARAM_TIMESTAMP, timestamp);
        String signature = computeSha1Signature(signedParams, properties.effectiveApiSecret());

        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add(PARAM_PUBLIC_ID, publicId);
        form.add(PARAM_INVALIDATE, PARAM_TRUE);
        form.add(PARAM_TIMESTAMP, timestamp);
        form.add("api_key", properties.effectiveApiKey());
        form.add("signature", signature);

        String endpoint = properties.effectiveUploadBaseUrl() + "/" + properties.effectiveCloudName()
                + "/image/destroy";
        try {
            String responseBody = restClient.post()
                    .uri(endpoint)
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(String.class);
            JsonNode root = jsonMapper.readTree(responseBody);
            String result = root.path("result").asString("").trim();
            if (!"ok".equals(result) && !"not found".equals(result)) {
                throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar delete returned unexpected status.");
            }
        } catch (ServiceUnavailableException ex) {
            throw ex;
        } catch (RestClientResponseException ex) {
            log.warn("Cloudinary avatar destroy failed status={}", ex.getStatusCode().value());
            throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar delete failed.", ex);
        } catch (RuntimeException ex) {
            log.warn("Cloudinary avatar destroy failed type={}", ex.getClass().getSimpleName());
            throw new ServiceUnavailableException(CODE_UPLOAD_FAILED, "Avatar delete failed.", ex);
        }
    }

    public static String toOptimizedDeliveryUrl(String secureUrl) {
        if (secureUrl == null || secureUrl.isBlank()) {
            return secureUrl;
        }
        int markerIdx = secureUrl.indexOf(UPLOAD_PATH_MARKER);
        if (markerIdx < 0 || secureUrl.contains("f_auto")) {
            return secureUrl;
        }
        int insertAt = markerIdx + UPLOAD_PATH_MARKER.length();
        return secureUrl.substring(0, insertAt) + DELIVERY_OPTIMIZATION_SEGMENT + secureUrl.substring(insertAt);
    }

    public static String computeSha1Signature(Map<String, String> sortedParams, String apiSecret) {
        String canonical = sortedParams.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + entry.getValue())
                .collect(Collectors.joining("&"));
        String payload = canonical + apiSecret;
        try {
            byte[] digest = MessageDigest.getInstance("SHA-1")
                    .digest(payload.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-1 unavailable in JVM", ex);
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

    private static final class NamedByteArrayResource extends ByteArrayResource {

        private final String filename;

        private NamedByteArrayResource(byte[] byteArray, String filename) {
            super(byteArray);
            this.filename = filename;
        }

        @Override
        public String getFilename() {
            return filename;
        }

        @Override
        public boolean equals(Object other) {
            if (this == other) {
                return true;
            }
            if (!(other instanceof NamedByteArrayResource that)) {
                return false;
            }
            return super.equals(other) && Objects.equals(filename, that.filename);
        }

        @Override
        public int hashCode() {
            return Objects.hash(super.hashCode(), filename);
        }
    }

    public record UploadResult(String secureUrl, String publicId) {
    }
}
