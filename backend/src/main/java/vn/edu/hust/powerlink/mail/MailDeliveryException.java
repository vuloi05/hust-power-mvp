package vn.edu.hust.powerlink.mail;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;
import vn.edu.hust.powerlink.common.exception.ApiException;

public final class MailDeliveryException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "MAIL_DELIVERY_FAILED";
    private static final String TYPE_SLUG = "mail-delivery-failed";

    public MailDeliveryException(String message) {
        super(HttpStatus.SERVICE_UNAVAILABLE, CODE, TYPE_SLUG, message, List.of(), List.of());
    }

    public MailDeliveryException(String message, Throwable cause) {
        super(HttpStatus.SERVICE_UNAVAILABLE, CODE, TYPE_SLUG, message, List.of(), List.of());
        initCause(cause);
    }
}
