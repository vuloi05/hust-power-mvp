package vn.edu.hust.powerlink.topology;

import java.util.List;

public record RoomSummaryResponse(
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String buildingCode,
        int floorNumber,
        String roomProfile,
        int capacitySeats,
        double layoutWidth,
        double layoutHeight,
        String noiseLevel,
        boolean hasNearWindow,
        int freePorts,
        int totalPorts,
        int availableDesksCount,
        int totalDesks,
        int availableDesks,
        List<OutletType> outletTypes
) {

    public RoomSummaryResponse {
        outletTypes = outletTypes == null ? List.of() : List.copyOf(outletTypes);
    }
}
