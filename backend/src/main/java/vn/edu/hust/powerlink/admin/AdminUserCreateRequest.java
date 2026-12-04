package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record AdminUserCreateRequest(
        @NotBlank @Size(min = 3, max = 64) String username,
        @NotBlank @Size(min = 8, max = 72) String password,
        @NotBlank String role,
        @NotBlank @Size(max = 120) String displayName,
        @StudentCode String studentCode,
        @Positive Long counterId,
        String counterCode,
        Boolean enabled
) {
}
