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
        long nearbyCountersCount
) {

    public BuildingSummaryResponse {
        architecturalCueKeys = architecturalCueKeys == null
                ? List.of()
                : List.copyOf(architecturalCueKeys);
    }
}
