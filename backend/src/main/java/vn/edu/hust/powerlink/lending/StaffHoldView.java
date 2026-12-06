package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record StaffHoldView(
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
}
