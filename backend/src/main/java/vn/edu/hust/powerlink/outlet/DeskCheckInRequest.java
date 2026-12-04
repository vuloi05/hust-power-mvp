package vn.edu.hust.powerlink.outlet;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record DeskCheckInRequest(
        @StudentCode String studentCode,
        String shiftCode,
        @Min(1) @Max(20) Integer portCount
) {
}
