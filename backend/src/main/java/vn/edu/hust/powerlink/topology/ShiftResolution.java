package vn.edu.hust.powerlink.topology;

import java.time.LocalTime;
import java.time.ZonedDateTime;

public record ShiftResolution(
        ClassShiftEntity shiftEntity,
        ShiftCode shiftCode,
        boolean previewNextShift,
        LocalTime windowEndTime,
        ZonedDateTime nowIct
) {
}
