package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.NotNull;

public record AdminLendingSettingsPatchRequest(
        @NotNull(message = "allowWalkInUnregisteredCheckout is required")
        Boolean allowWalkInUnregisteredCheckout
) {
}
