package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record StaffHoldView(
        long holdId,
        long counterId,
        String counterCode,
        String studentCode,
        String studentName,
        String pickupCode,
        String qrPayload,
        boolean needExtensionCord,
        Integer laptopBatteryPercent,
        HoldStatus status,
        Instant heldAt,
        Instant expiresAt,
        int requestedLoanMinutes
) {

    public StaffHoldView(
            long holdId,
            long counterId,
            String counterCode,
            String studentCode,
            String pickupCode,
            String qrPayload,
            boolean needExtensionCord,
            Integer laptopBatteryPercent,
            HoldStatus status,
            Instant heldAt,
            Instant expiresAt
    ) {
        this(
                holdId,
                counterId,
                counterCode,
                studentCode,
                null,
                pickupCode,
                qrPayload,
                needExtensionCord,
                laptopBatteryPercent,
                status,
                heldAt,
                expiresAt,
                120
        );
    }

    public StaffHoldView(
            long holdId,
            long counterId,
            String counterCode,
            String studentCode,
            String pickupCode,
            String qrPayload,
            boolean needExtensionCord,
            Integer laptopBatteryPercent,
            HoldStatus status,
            Instant heldAt,
            Instant expiresAt,
            int requestedLoanMinutes
    ) {
        this(
                holdId,
                counterId,
                counterCode,
                studentCode,
                null,
                pickupCode,
                qrPayload,
                needExtensionCord,
                laptopBatteryPercent,
                status,
                heldAt,
                expiresAt,
                requestedLoanMinutes
        );
    }
}
