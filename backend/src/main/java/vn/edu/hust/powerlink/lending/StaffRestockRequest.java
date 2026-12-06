package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Min;

public record StaffRestockRequest(
        @Min(value = 0, message = "addedBatteries must be >= 0")
        Integer addedBatteries,
        @Min(value = 0, message = "addedExtensionCords must be >= 0")
        Integer addedExtensionCords
) {
}
