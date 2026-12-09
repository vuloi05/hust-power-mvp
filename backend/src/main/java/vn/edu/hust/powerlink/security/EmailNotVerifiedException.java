package vn.edu.hust.powerlink.security;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;
import vn.edu.hust.powerlink.common.exception.ApiException;

public class EmailNotVerifiedException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "EMAIL_NOT_VERIFIED";
    private static final String TYPE_SLUG = "email-not-verified";

    public EmailNotVerifiedException(String message) {
        super(HttpStatus.FORBIDDEN, CODE, TYPE_SLUG, message, List.of(), List.of());
    }
}
