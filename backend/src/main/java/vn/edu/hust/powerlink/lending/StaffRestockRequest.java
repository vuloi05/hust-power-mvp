package vn.edu.hust.powerlink.lending;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

public record StaffRestockRequest(
        @Min(value = 0, message = "addedBatteries must be >= 0")
        @Max(value = 500, message = "addedBatteries must be <= 500")
        Integer addedBatteries,
        @Min(value = 0, message = "addedExtensionCords must be >= 0")
        @Max(value = 500, message = "addedExtensionCords must be <= 500")
        Integer addedExtensionCords
) {
}
