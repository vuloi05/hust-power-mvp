package vn.edu.hust.powerlink.outlet;

import java.util.List;
import vn.edu.hust.powerlink.topology.ContextualRoomGuidanceResponse;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;

public record RoomMapDetailResponse(
        RoomDetailDto room,
        List<DeskNodeDto> desks,
        List<RoomSummaryResponse> nearbyAvailableRooms,
        String resolvedShiftCode,
        boolean previewNextShift,
        boolean viewOnly,
        ContextualRoomGuidanceResponse contextualGuidance
) {
    public RoomMapDetailResponse {
        desks = List.copyOf(desks);
        nearbyAvailableRooms = List.copyOf(nearbyAvailableRooms);
    }

    public RoomMapDetailResponse(
            RoomDetailDto room,
            List<DeskNodeDto> desks,
            List<RoomSummaryResponse> nearbyAvailableRooms,
            String resolvedShiftCode,
            boolean previewNextShift
    ) {
        this(
                room,
                desks,
                nearbyAvailableRooms,
                resolvedShiftCode,
                previewNextShift,
                room != null && room.viewOnly(),
                null
        );
    }
}
