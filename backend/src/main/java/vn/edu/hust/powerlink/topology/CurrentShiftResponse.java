package vn.edu.hust.powerlink.topology;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;

public record CurrentShiftResponse(
        ShiftInfoResponse currentShift,
        List<ShiftInfoResponse> allShifts,
        boolean checkInOpen,
        String activeCheckInShiftCode,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        Instant nextBoundaryAt
) {
    public CurrentShiftResponse {
        allShifts = List.copyOf(allShifts);
    }

    public CurrentShiftResponse(
            ShiftInfoResponse currentShift,
            List<ShiftInfoResponse> allShifts
    ) {
        this(
                currentShift,
                allShifts,
                currentShift != null && !ShiftService.BETWEEN_SHIFTS_CODE.equals(currentShift.code()),
                currentShift != null && !ShiftService.BETWEEN_SHIFTS_CODE.equals(currentShift.code())
                        ? currentShift.code()
                        : null,
                null
        );
    }

    public CurrentShiftResponse(
            ShiftInfoResponse currentShift,
            List<ShiftInfoResponse> allShifts,
            boolean checkInOpen,
            String activeCheckInShiftCode
    ) {
        this(currentShift, allShifts, checkInOpen, activeCheckInShiftCode, null);
    }
}
