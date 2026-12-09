package vn.edu.hust.powerlink.outlet;

import java.util.List;

public record FloorMapResponse(
        String buildingCode,
        int floorNumber,
        String resolvedShiftCode,
        boolean previewNextShift,
        List<RoomMapDetailResponse> rooms
) {
    public FloorMapResponse {
        rooms = List.copyOf(rooms);
    }
}
