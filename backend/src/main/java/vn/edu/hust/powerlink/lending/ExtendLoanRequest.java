package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.NotNull;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record ExtendLoanRequest(
        @StudentCode
        String studentCode,
        @NotNull(message = "extendMinutes is required")
        @ValidExtendMinutes
        Integer extendMinutes
) {
}
