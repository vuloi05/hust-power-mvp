package vn.edu.hust.powerlink.vision;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.Instant;

public record VisionHeartbeatRequest(
        @NotBlank @Size(max = 32) String cameraCode,
        @NotNull CameraSourceKind sourceKind,
        boolean blurActive,
        @NotNull Instant observedAt,
        Instant loopEpochAt,
        @Positive Long loopDurationMs
) {
}
