package vn.edu.hust.powerlink.security;

import java.io.Serial;
import java.io.Serializable;

public record StaffPrincipal(
        String username,
        String role,
        String counterCode
) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;
}
