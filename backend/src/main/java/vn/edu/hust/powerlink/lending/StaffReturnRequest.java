package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record StaffReturnRequest(
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId,
        @Size(max = 500, message = "conditionNote must not exceed 500 characters")
        String conditionNote,
        BatteryUnitStatus returnedUnitStatus,
        @Min(value = 0, message = "returnedChargePercent must be >= 0")
        @Max(value = 100, message = "returnedChargePercent must be <= 100")
        Integer returnedChargePercent
) {
    public StaffReturnRequest(Long counterId, String conditionNote) {
        this(counterId, conditionNote, null, null);
    }
}
