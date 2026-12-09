package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class BadRequestException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "VALIDATION_ERROR";
    private static final String TYPE_SLUG = "validation-error";

    public BadRequestException(String message) {
        super(HttpStatus.BAD_REQUEST, CODE, TYPE_SLUG, message, List.of(), List.of());
    }

    public BadRequestException(String message, List<FieldViolation> violations) {
        super(HttpStatus.BAD_REQUEST, CODE, TYPE_SLUG, message, violations, List.of());
    }

    public BadRequestException(String message, List<FieldViolation> violations, Throwable cause) {
        super(HttpStatus.BAD_REQUEST, CODE, TYPE_SLUG, message, violations, List.of(), cause);
    }

    public BadRequestException(String code, String typeSlug, String message, List<FieldViolation> violations) {
        super(HttpStatus.BAD_REQUEST, code, typeSlug, message, violations, List.of());
    }
}
