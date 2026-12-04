package vn.edu.hust.powerlink.topology;

import java.util.List;

public record RoomsResponse(
        List<RoomSummaryResponse> rooms,
        String resolvedShiftCode,
        boolean previewNextShift,
        ContextualRoomGuidanceResponse contextualGuidance
) {
    public RoomsResponse {
        rooms = List.copyOf(rooms);
    }
}
