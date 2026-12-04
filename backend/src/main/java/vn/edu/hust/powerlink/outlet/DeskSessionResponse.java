package vn.edu.hust.powerlink.outlet;

import java.time.Instant;

public record DeskSessionResponse(
        long sessionId,
        long deskId,
        String deskCode,
        String roomCode,
        DeskSessionStatus status,
        Instant checkedInAt,
        Instant autoResetAt,
        Instant endedAt
) {
}
