package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class UnauthorizedStaffException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "UNAUTHORIZED_STAFF";
    private static final String TYPE_SLUG = "unauthorized-staff";

    public UnauthorizedStaffException(String message) {
        super(HttpStatus.UNAUTHORIZED, CODE, TYPE_SLUG, message, List.of(), List.of());
    }
}
