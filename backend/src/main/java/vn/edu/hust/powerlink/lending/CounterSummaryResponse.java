package vn.edu.hust.powerlink.lending;

import vn.edu.hust.powerlink.common.exception.SuggestedAlternative;

public record CounterSummaryResponse(
        long id,
        String code,
        String buildingCode,
        int floorNumber,
        String locationNoteVi,
        String locationNoteEn,
        String locationNoteJa,
        int availableBatteries,
        int totalBatteries,
        int availableExtensionCords,
        int totalExtensionCords,
        CounterSpecDto spec,
        SuggestedAlternative nearestAvailableCounter
) {
}
