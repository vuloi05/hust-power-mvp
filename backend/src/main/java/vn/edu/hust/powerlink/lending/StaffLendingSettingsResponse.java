package vn.edu.hust.powerlink.lending;

public record StaffLendingSettingsResponse(
        boolean allowWalkInUnregisteredCheckout,
        int maxRestockDelta,
        int maxLoanDurationMinutes,
        int loanReminderMinutes,
        int extensionWindowMinutes
) {

    public StaffLendingSettingsResponse(boolean allowWalkInUnregisteredCheckout, int maxRestockDelta) {
        this(allowWalkInUnregisteredCheckout, maxRestockDelta, 120, 5, 5);
    }
}
