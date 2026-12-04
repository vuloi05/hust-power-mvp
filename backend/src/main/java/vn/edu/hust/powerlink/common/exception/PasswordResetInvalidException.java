package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class PasswordResetInvalidException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "INVALID_RESET_CODE";
    private static final String TYPE_SLUG = "invalid-reset-code";

    public PasswordResetInvalidException(String message) {
        super(HttpStatus.BAD_REQUEST, CODE, TYPE_SLUG, message, List.of(), List.of());
    }
}
