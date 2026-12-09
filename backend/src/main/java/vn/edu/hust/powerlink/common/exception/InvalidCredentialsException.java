package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class InvalidCredentialsException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "INVALID_CREDENTIALS";
    private static final String TYPE_SLUG = "invalid-credentials";

    public InvalidCredentialsException(String message) {
        super(HttpStatus.UNAUTHORIZED, CODE, TYPE_SLUG, message, List.of(), List.of());
    }

    public InvalidCredentialsException(String code, String typeSlug, String message) {
        super(HttpStatus.UNAUTHORIZED, code, typeSlug, message, List.of(), List.of());
    }
}
