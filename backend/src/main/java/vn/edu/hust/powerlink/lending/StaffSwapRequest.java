package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record StaffSwapRequest(
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId,
        BatteryUnitStatus returnedUnitStatus,
        @Min(value = 0, message = "returnedChargePercent must be >= 0")
        @Max(value = 100, message = "returnedChargePercent must be <= 100")
        Integer returnedChargePercent
) {
    public StaffSwapRequest(Long counterId) {
        this(counterId, null, null);
    }
}
