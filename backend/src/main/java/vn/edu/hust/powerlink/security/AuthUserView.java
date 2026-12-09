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
        boolean mustSetPassword,
        String avatarUrl
) {

    public AuthUserView(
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
        this(
                id,
                username,
                role,
                displayName,
                studentCode,
                email,
                counterId,
                counterCode,
                authProvider,
                mustSetPassword,
                null
        );
    }
}
