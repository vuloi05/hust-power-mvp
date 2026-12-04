package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record StaffReturnRequest(
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId,
        @Size(max = 500, message = "conditionNote must not exceed 500 characters")
        String conditionNote
) {
}
