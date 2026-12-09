package vn.edu.hust.powerlink.config;

import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;
import org.springframework.core.env.Environment;

@ConfigurationProperties(prefix = "powerlink.cloudinary")
public record PowerlinkCloudinaryProperties(
        String cloudName,
        String apiKey,
        String apiSecret,
        String folder,
        String uploadBaseUrl
) {

    public static final String DEFAULT_UPLOAD_BASE_URL = "https://api.cloudinary.com/v1_1";
    private static final String FOLDER_PREFIX = "powerlink/";
    private static final String FOLDER_SUFFIX = "/avatars";

    @ConstructorBinding
    public PowerlinkCloudinaryProperties {
    }

    public PowerlinkCloudinaryProperties() {
        this("", "", "", "", DEFAULT_UPLOAD_BASE_URL);
    }

    public boolean isConfigured() {
        return isNonBlank(cloudName) && isNonBlank(apiKey) && isNonBlank(apiSecret);
    }

    public String effectiveCloudName() {
        return cloudName == null ? "" : cloudName.trim();
    }

    public String effectiveApiKey() {
        return apiKey == null ? "" : apiKey.trim();
    }

    public String effectiveApiSecret() {
        return apiSecret == null ? "" : apiSecret.trim();
    }

    public String effectiveUploadBaseUrl() {
        if (uploadBaseUrl == null || uploadBaseUrl.isBlank()) {
            return DEFAULT_UPLOAD_BASE_URL;
        }
        String trimmed = uploadBaseUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed.isEmpty() ? DEFAULT_UPLOAD_BASE_URL : trimmed;
    }

    public String resolveFolder(Environment environment) {
        if (folder != null && !folder.isBlank()) {
            String trimmed = folder.trim();
            while (trimmed.startsWith("/")) {
                trimmed = trimmed.substring(1);
            }
            while (trimmed.endsWith("/")) {
                trimmed = trimmed.substring(0, trimmed.length() - 1);
            }
            if (!trimmed.isEmpty()) {
                return trimmed;
            }
        }
        String envTag = resolveEnvTag(environment);
        return FOLDER_PREFIX + envTag + FOLDER_SUFFIX;
    }

    private static String resolveEnvTag(Environment environment) {
        if (environment == null) {
            return "local";
        }
        String[] active = environment.getActiveProfiles();
        if (active.length == 0) {
            return "local";
        }
        for (String profile : active) {
            String normalized = profile == null ? "" : profile.trim().toLowerCase(Locale.ROOT);
            if ("prod".equals(normalized) || "docker".equals(normalized) || "test".equals(normalized)) {
                return normalized;
            }
        }
        String first = active[0] == null ? "" : active[0].trim().toLowerCase(Locale.ROOT);
        return first.isEmpty() ? "local" : first;
    }

    private static boolean isNonBlank(String value) {
        return value != null && !value.isBlank();
    }
}
