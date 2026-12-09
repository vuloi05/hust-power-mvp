package vn.edu.hust.powerlink.admin;

import java.time.Instant;

public record LendingSettingsView(
        boolean allowWalkInUnregisteredCheckout,
        int maxRestockDelta,
        int maxLoanDurationMinutes,
        int loanReminderMinutes,
        int extensionWindowMinutes,
        String updatedBy,
        Instant updatedAt
) {
}
