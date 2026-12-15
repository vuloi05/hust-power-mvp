package vn.edu.hust.powerlink.topology;

import java.util.List;

public record BuildingSummaryResponse(
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String zone,
        boolean powerLinkEnabled,
        int floors,
        double mapX,
        double mapZ,
        double footprintW,
        double footprintD,
        double height,
        String silhouetteType,
        String architecturalCues,
        List<String> architecturalCueKeys,
        long totalDesks,
        long availablePortsCount,
        long nearbyCountersCount,
        boolean viewOnly,
        List<BuildingFloorSummaryDto> floorFunctions
) {

    public BuildingSummaryResponse {
        architecturalCueKeys = architecturalCueKeys == null
                ? List.of()
                : List.copyOf(architecturalCueKeys);
        floorFunctions = floorFunctions == null
                ? List.of()
                : List.copyOf(floorFunctions);
    }

    public BuildingSummaryResponse(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String zone,
            boolean powerLinkEnabled,
            int floors,
            double mapX,
            double mapZ,
            double footprintW,
            double footprintD,
            double height,
            String silhouetteType,
            String architecturalCues,
            List<String> architecturalCueKeys,
            long totalDesks,
            long availablePortsCount,
            long nearbyCountersCount
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                zone,
                powerLinkEnabled,
                floors,
                mapX,
                mapZ,
                footprintW,
                footprintD,
                height,
                silhouetteType,
                architecturalCues,
                architecturalCueKeys,
                totalDesks,
                availablePortsCount,
                nearbyCountersCount,
                !powerLinkEnabled,
                List.of()
        );
    }
}
