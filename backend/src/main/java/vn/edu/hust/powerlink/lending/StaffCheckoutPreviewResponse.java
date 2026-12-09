package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record StaffCheckoutPreviewResponse(
        String studentCode,
        String studentName,
        boolean registeredStudent,
        long counterId,
        String counterCode,
        Long holdId,
        String pickupCode,
        Long suggestedBatteryUnitId,
        String suggestedBatterySerial,
        int suggestedBatteryChargePercent,
        int availableBatteries,
        int totalBatteries,
        boolean needExtensionCord,
        int requestedLoanMinutes,
        Instant expectedDueAt
) {
}
