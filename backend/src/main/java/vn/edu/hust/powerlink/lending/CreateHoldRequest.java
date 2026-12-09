package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record CreateHoldRequest(
        @NotNull(message = "counterId is required")
        @Positive(message = "counterId must be positive")
        Long counterId,
        @StudentCode
        String studentCode,
        Boolean needExtensionCord,
        @Min(value = 0, message = "laptopBatteryPercent must be between 0 and 100")
        @Max(value = 100, message = "laptopBatteryPercent must be between 0 and 100")
        Integer laptopBatteryPercent,
        Integer requestedLoanMinutes
) {

    public CreateHoldRequest(
            Long counterId,
            String studentCode,
            Boolean needExtensionCord,
            Integer laptopBatteryPercent
    ) {
        this(counterId, studentCode, needExtensionCord, laptopBatteryPercent, null);
    }
}
