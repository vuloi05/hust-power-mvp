package vn.edu.hust.powerlink.admin;

import java.util.List;
import vn.edu.hust.powerlink.lending.CounterSummaryResponse;

public record AdminOverviewResponse(
        long totalBuildings,
        long enabledBuildings,
        String currentShiftCode,
        long totalDesks,
        long desksWithOutlets,
        long totalOutletPorts,
        long freeOutletPorts,
        long maintenanceDesksCount,
        long activeDeskSessions,
        long activeHolds,
        long activeLoans,
        long overdueLoans,
        long openReportsCount,
        int totalBatteries,
        int availableBatteries,
        int totalExtensionCords,
        int availableExtensionCords,
        List<CounterSummaryResponse> counters
) {

    public AdminOverviewResponse {
        counters = counters == null ? List.of() : List.copyOf(counters);
    }
}
