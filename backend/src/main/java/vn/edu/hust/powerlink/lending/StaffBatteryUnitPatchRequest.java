package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

public record StaffBatteryUnitPatchRequest(
        @NotNull(message = "status is required")
        BatteryUnitStatus status,
        @Min(value = 0, message = "chargePercent must be >= 0")
        @Max(value = 100, message = "chargePercent must be <= 100")
        Integer chargePercent
) {
}
