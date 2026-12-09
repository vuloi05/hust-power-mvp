package vn.edu.hust.powerlink.admin;

import java.time.Instant;

public record AdminUserView(
        long id,
        String username,
        String role,
        String displayName,
        String studentCode,
        String email,
        Long counterId,
        String counterCode,
        String authProvider,
        boolean mustSetPassword,
        boolean enabled,
        Instant createdAt,
        String avatarUrl
) {
}
