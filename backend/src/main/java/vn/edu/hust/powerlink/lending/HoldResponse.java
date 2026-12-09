package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record HoldResponse(
        long holdId,
        String pickupCode,
        String qrPayload,
        String counterCode,
        HoldStatus status,
        boolean needExtensionCord,
        Instant heldAt,
        Instant expiresAt,
        int requestedLoanMinutes
) {

    public HoldResponse(
            long holdId,
            String pickupCode,
            String qrPayload,
            String counterCode,
            HoldStatus status,
            boolean needExtensionCord,
            Instant heldAt,
            Instant expiresAt
    ) {
        this(holdId, pickupCode, qrPayload, counterCode, status, needExtensionCord, heldAt, expiresAt, 120);
    }
}
