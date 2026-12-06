package vn.edu.hust.powerlink.admin;

import java.time.Instant;

public record LendingSettingsView(
        boolean allowWalkInUnregisteredCheckout,
        int maxRestockDelta,
        String updatedBy,
        Instant updatedAt
) {
}
