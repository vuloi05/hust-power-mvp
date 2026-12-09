package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class PayloadTooLargeException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "PAYLOAD_TOO_LARGE";
    private static final String TYPE_SLUG = "payload-too-large";

    public PayloadTooLargeException(String message) {
        super(HttpStatus.CONTENT_TOO_LARGE, CODE, TYPE_SLUG, message, List.of(), List.of());
    }

    public PayloadTooLargeException(String message, List<FieldViolation> violations) {
        super(HttpStatus.CONTENT_TOO_LARGE, CODE, TYPE_SLUG, message, violations, List.of());
    }
}
