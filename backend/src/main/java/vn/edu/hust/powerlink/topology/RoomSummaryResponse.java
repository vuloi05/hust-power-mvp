package vn.edu.hust.powerlink.topology;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public record RoomSummaryResponse(
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String buildingCode,
        int floorNumber,
        String roomProfile,
        Integer capacitySeats,
        double layoutWidth,
        double layoutHeight,
        String noiseLevel,
        boolean hasNearWindow,
        int freePorts,
        int totalPorts,
        int availableDesksCount,
        int totalDesks,
        int availableDesks,
        List<OutletType> outletTypes,
        @JsonProperty("isEstimated") boolean isEstimated,
        boolean viewOnly,
        String sourceRef,
        boolean hasCamera
) {

    public RoomSummaryResponse {
        outletTypes = outletTypes == null ? List.of() : List.copyOf(outletTypes);
    }

    public RoomSummaryResponse(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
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
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                freePorts,
                totalPorts,
                availableDesksCount,
                totalDesks,
                availableDesks,
                outletTypes,
                false,
                false,
                null,
                false
        );
    }

    public RoomSummaryResponse(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
            double layoutWidth,
            double layoutHeight,
            String noiseLevel,
            boolean hasNearWindow,
            int freePorts,
            int totalPorts,
            int availableDesksCount,
            int totalDesks,
            int availableDesks,
            List<OutletType> outletTypes,
            boolean isEstimated
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                freePorts,
                totalPorts,
                availableDesksCount,
                totalDesks,
                availableDesks,
                outletTypes,
                isEstimated,
                false,
                null,
                false
        );
    }

    public RoomSummaryResponse(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
            double layoutWidth,
            double layoutHeight,
            String noiseLevel,
            boolean hasNearWindow,
            int freePorts,
            int totalPorts,
            int availableDesksCount,
            int totalDesks,
            int availableDesks,
            List<OutletType> outletTypes,
            boolean isEstimated,
            boolean viewOnly,
            String sourceRef
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                freePorts,
                totalPorts,
                availableDesksCount,
                totalDesks,
                availableDesks,
                outletTypes,
                isEstimated,
                viewOnly,
                sourceRef,
                false
        );
    }
}
