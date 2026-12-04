package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.io.Serializable;

public record FieldViolation(
        String field,
        String message
) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;
}
