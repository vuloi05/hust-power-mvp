package vn.edu.hust.powerlink.topology;

import java.util.List;

public record CurrentShiftResponse(
        ShiftInfoResponse currentShift,
        List<ShiftInfoResponse> allShifts
) {
    public CurrentShiftResponse {
        allShifts = List.copyOf(allShifts);
    }
}
