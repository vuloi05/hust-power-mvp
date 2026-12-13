package vn.edu.hust.powerlink.vision;

import java.time.Instant;
import java.util.List;

public record RoomCameraResponse(
        String roomCode,
        String cameraCode,
        boolean hasCamera,
        CameraSourceKind sourceKind,
        boolean isDemo,
        boolean enabled,
        CameraHealthStatus healthStatus,
        boolean blurEnforced,
        String noticeTextVi,
        String noticeTextEn,
        String noticeTextJa,
        String streamUrl,
        Instant loopEpochAt,
        Long loopDurationMs,
        Instant serverNow,
        List<VisionDeskOverlayDto> overlays
) {
    public RoomCameraResponse {
        overlays = overlays == null ? List.of() : List.copyOf(overlays);
    }
}
