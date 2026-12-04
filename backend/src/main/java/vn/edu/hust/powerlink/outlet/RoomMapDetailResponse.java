package vn.edu.hust.powerlink.outlet;

import java.util.List;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;

public record RoomMapDetailResponse(
        RoomDetailDto room,
        List<DeskNodeDto> desks,
        List<RoomSummaryResponse> nearbyAvailableRooms,
        String resolvedShiftCode,
        boolean previewNextShift
) {
    public RoomMapDetailResponse {
        desks = List.copyOf(desks);
        nearbyAvailableRooms = List.copyOf(nearbyAvailableRooms);
    }
}
