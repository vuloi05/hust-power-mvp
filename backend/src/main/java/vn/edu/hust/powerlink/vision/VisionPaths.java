package vn.edu.hust.powerlink.vision;

public final class VisionPaths {

    public static final String INTERNAL_VISION_PREFIX = "/internal/v1/vision";
    private static final String ROOMS_PREFIX = "/api/v1/rooms/";
    private static final String CAMERA_SUFFIX = "/camera";
    private static final String CAMERA_STREAM_SUFFIX = "/camera/stream";
    private static final String EVENTS_SUFFIX = "/events";

    private VisionPaths() {
    }

    public static boolean isInternalVisionPath(String uri) {
        return uri != null
                && (INTERNAL_VISION_PREFIX.equals(uri) || uri.startsWith(INTERNAL_VISION_PREFIX + "/"));
    }

    public static boolean isRoomVisionPublicPath(String uri) {
        String suffix = extractSingleRoomSubpath(uri);
        return CAMERA_SUFFIX.equals(suffix)
                || CAMERA_STREAM_SUFFIX.equals(suffix)
                || EVENTS_SUFFIX.equals(suffix);
    }

    public static boolean isRoomEventsPath(String uri) {
        return EVENTS_SUFFIX.equals(extractSingleRoomSubpath(uri));
    }

    public static boolean isRoomCameraStreamPath(String uri) {
        return CAMERA_STREAM_SUFFIX.equals(extractSingleRoomSubpath(uri));
    }

    private static String extractSingleRoomSubpath(String uri) {
        if (uri == null || !uri.startsWith(ROOMS_PREFIX)) {
            return null;
        }
        String rest = uri.substring(ROOMS_PREFIX.length());
        int slashIdx = rest.indexOf('/');
        if (slashIdx <= 0) {
            return null;
        }
        return rest.substring(slashIdx);
    }
}
