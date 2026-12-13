package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.vision")
public record PowerlinkVisionProperties(
        boolean enabled,
        String internalSecret,
        String visionServiceUrl,
        long heartbeatStaleSeconds,
        long advisoryEmptySeconds,
        int maxSsePerRoom,
        int maxSsePerUserPerRoom,
        int maxSseTotal,
        String demoNoticeVi,
        String demoNoticeEn,
        String demoNoticeJa
) {

    public static final long DEFAULT_HEARTBEAT_STALE_SECONDS = 15L;
    public static final long DEFAULT_ADVISORY_EMPTY_SECONDS = 120L;
    public static final int DEFAULT_MAX_SSE_PER_ROOM = 60;
    public static final int DEFAULT_MAX_SSE_PER_USER_PER_ROOM = 3;
    public static final int DEFAULT_MAX_SSE_TOTAL = 300;
    public static final String DEFAULT_VISION_SERVICE_URL = "http://vision-service:8002";

    @ConstructorBinding
    public PowerlinkVisionProperties {
        if (heartbeatStaleSeconds < 1L) {
            heartbeatStaleSeconds = DEFAULT_HEARTBEAT_STALE_SECONDS;
        }
        if (advisoryEmptySeconds < 1L) {
            advisoryEmptySeconds = DEFAULT_ADVISORY_EMPTY_SECONDS;
        }
        if (maxSsePerRoom < 1) {
            maxSsePerRoom = DEFAULT_MAX_SSE_PER_ROOM;
        }
        if (maxSsePerUserPerRoom < 1) {
            maxSsePerUserPerRoom = DEFAULT_MAX_SSE_PER_USER_PER_ROOM;
        }
        if (maxSseTotal < 1) {
            maxSseTotal = DEFAULT_MAX_SSE_TOTAL;
        }
        if (visionServiceUrl == null || visionServiceUrl.isBlank()) {
            visionServiceUrl = DEFAULT_VISION_SERVICE_URL;
        } else {
            visionServiceUrl = visionServiceUrl.trim();
        }
        internalSecret = internalSecret == null ? "" : internalSecret.trim();
        demoNoticeVi = demoNoticeVi == null ? "" : demoNoticeVi.trim();
        demoNoticeEn = demoNoticeEn == null ? "" : demoNoticeEn.trim();
        demoNoticeJa = demoNoticeJa == null ? "" : demoNoticeJa.trim();
    }

    public PowerlinkVisionProperties(
            boolean enabled,
            String internalSecret,
            String visionServiceUrl,
            long heartbeatStaleSeconds,
            long advisoryEmptySeconds,
            int maxSsePerRoom,
            int maxSsePerUserPerRoom,
            int maxSseTotal
    ) {
        this(
                enabled,
                internalSecret,
                visionServiceUrl,
                heartbeatStaleSeconds,
                advisoryEmptySeconds,
                maxSsePerRoom,
                maxSsePerUserPerRoom,
                maxSseTotal,
                "",
                "",
                ""
        );
    }

    public PowerlinkVisionProperties() {
        this(
                false,
                "",
                DEFAULT_VISION_SERVICE_URL,
                DEFAULT_HEARTBEAT_STALE_SECONDS,
                DEFAULT_ADVISORY_EMPTY_SECONDS,
                DEFAULT_MAX_SSE_PER_ROOM,
                DEFAULT_MAX_SSE_PER_USER_PER_ROOM,
                DEFAULT_MAX_SSE_TOTAL,
                "",
                "",
                ""
        );
    }

    public boolean hasInternalSecret() {
        return !internalSecret.isBlank();
    }
}
