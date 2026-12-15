package vn.edu.hust.powerlink.outlet;

import java.util.List;
import vn.edu.hust.powerlink.topology.BuildingFloorSummaryDto;
import vn.edu.hust.powerlink.topology.ContextualRoomGuidanceResponse;

public record FloorMapResponse(
        String buildingCode,
        int floorNumber,
        String resolvedShiftCode,
        boolean previewNextShift,
        List<RoomMapDetailResponse> rooms,
        boolean viewOnly,
        BuildingFloorSummaryDto floorMeta,
        ContextualRoomGuidanceResponse contextualGuidance
) {
    public FloorMapResponse {
        rooms = List.copyOf(rooms);
    }

    public FloorMapResponse(
            String buildingCode,
            int floorNumber,
            String resolvedShiftCode,
            boolean previewNextShift,
            List<RoomMapDetailResponse> rooms
    ) {
        this(buildingCode, floorNumber, resolvedShiftCode, previewNextShift, rooms, false, null, null);
    }
}
