package vn.edu.hust.powerlink.security;

import java.io.Serial;
import java.io.Serializable;

public record StudentPrincipal(String studentCode, boolean demoStudentSession) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    public StudentPrincipal(String studentCode) {
        this(studentCode, false);
    }
}
