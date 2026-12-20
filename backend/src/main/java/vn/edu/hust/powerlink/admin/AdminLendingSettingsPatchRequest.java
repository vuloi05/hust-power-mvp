package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import vn.edu.hust.powerlink.common.validation.MultipleOf;

public record AdminLendingSettingsPatchRequest(
        Boolean allowWalkInUnregisteredCheckout,
        @Min(value = 60, message = "maxLoanDurationMinutes must be between 60 and 480")
        @Max(value = 480, message = "maxLoanDurationMinutes must be between 60 and 480")
        @MultipleOf(value = 30, message = "maxLoanDurationMinutes must be a multiple of 30")
        Integer maxLoanDurationMinutes,
        @Min(value = 1, message = "loanReminderMinutes must be between 1 and 60")
        @Max(value = 60, message = "loanReminderMinutes must be between 1 and 60")
        Integer loanReminderMinutes,
        @Min(value = 1, message = "extensionWindowMinutes must be between 1 and 480")
        @Max(value = 480, message = "extensionWindowMinutes must be between 1 and 480")
        Integer extensionWindowMinutes
) {

    public AdminLendingSettingsPatchRequest(Boolean allowWalkInUnregisteredCheckout) {
        this(allowWalkInUnregisteredCheckout, null, null, null);
    }
}
