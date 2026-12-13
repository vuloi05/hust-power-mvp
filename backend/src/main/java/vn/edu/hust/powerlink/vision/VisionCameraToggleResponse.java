package vn.edu.hust.powerlink.vision;

import java.time.Instant;

public record VisionCameraToggleResponse(
        String roomCode,
        String cameraCode,
        boolean enabled,
        CameraHealthStatus healthStatus,
        String updatedBy,
        Instant updatedAt
) {
}
