package vn.edu.hust.powerlink.security;

import java.io.Serial;
import java.io.Serializable;

public record AdminPrincipal(
        String username,
        String role,
        String displayName
) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;
}
