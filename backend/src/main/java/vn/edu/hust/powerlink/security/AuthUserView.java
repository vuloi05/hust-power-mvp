package vn.edu.hust.powerlink.security;

public record AuthUserView(
        Long id,
        String username,
        String role,
        String displayName,
        String studentCode,
        String email,
        Long counterId,
        String counterCode,
        String authProvider,
        boolean mustSetPassword
) {
}
