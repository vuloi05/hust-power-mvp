package vn.edu.hust.powerlink.vision;

import java.time.Instant;
import java.util.List;

public record RoomVisionSsePayload(
        String eventType,
        String roomCode,
        String cameraCode,
        CameraHealthStatus healthStatus,
        boolean enabled,
        Instant serverNow,
        Instant loopEpochAt,
        Long loopDurationMs,
        List<VisionDeskOverlayDto> overlays
) {
    public RoomVisionSsePayload {
        overlays = overlays == null ? List.of() : List.copyOf(overlays);
    }
}
