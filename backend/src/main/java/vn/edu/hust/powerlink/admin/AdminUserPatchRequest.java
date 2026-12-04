package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record AdminUserPatchRequest(
        @Size(min = 8, max = 72) String password,
        String role,
        @Size(max = 120) String displayName,
        @StudentCode String studentCode,
        @Positive Long counterId,
        String counterCode,
        Boolean enabled
) {
}
