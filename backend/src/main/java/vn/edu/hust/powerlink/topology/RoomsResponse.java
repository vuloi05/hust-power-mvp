package vn.edu.hust.powerlink.topology;

import java.util.List;

public record RoomsResponse(
        List<RoomSummaryResponse> rooms,
        String resolvedShiftCode,
        boolean previewNextShift,
        ContextualRoomGuidanceResponse contextualGuidance,
        int excludedViewOnlyCount
) {
    public RoomsResponse {
        rooms = List.copyOf(rooms);
    }

    public RoomsResponse(
            List<RoomSummaryResponse> rooms,
            String resolvedShiftCode,
            boolean previewNextShift,
            ContextualRoomGuidanceResponse contextualGuidance
    ) {
        this(rooms, resolvedShiftCode, previewNextShift, contextualGuidance, 0);
    }
}
