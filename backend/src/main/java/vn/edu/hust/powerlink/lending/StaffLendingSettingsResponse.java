package vn.edu.hust.powerlink.lending;

public record StaffLendingSettingsResponse(
        boolean allowWalkInUnregisteredCheckout,
        int maxRestockDelta
) {
}
