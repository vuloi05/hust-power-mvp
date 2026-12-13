package vn.edu.hust.powerlink.vision;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record VisionCameraToggleRequest(
        @NotNull Boolean enabled,
        @Size(max = 255) String reason
) {
}
