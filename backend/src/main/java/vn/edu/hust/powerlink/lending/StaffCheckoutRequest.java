package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record StaffCheckoutRequest(
        @NotBlank(message = "studentCodeOrQr is required")
        @Size(max = 255, message = "studentCodeOrQr must not exceed 255 characters")
        String studentCodeOrQr,
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId,
        @Positive(message = "holdId must be positive")
        Long holdId,
        Boolean needExtensionCord
) {
}
