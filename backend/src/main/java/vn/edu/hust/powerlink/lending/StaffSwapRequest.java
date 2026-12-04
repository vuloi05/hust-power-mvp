package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record StaffSwapRequest(
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId
) {
}
