package vn.edu.hust.powerlink.admin;

import java.util.List;

public record AdminBuildingView(
        long id,
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String zone,
        boolean powerLinkEnabled,
        int floors,
        long totalDesks,
        long freePorts,
        long totalPorts,
        long nearbyCountersCount,
        String architecturalCues,
        List<String> architecturalCueKeys
) {

    public AdminBuildingView {
        architecturalCueKeys = architecturalCueKeys == null
                ? List.of()
                : List.copyOf(architecturalCueKeys);
    }
}
