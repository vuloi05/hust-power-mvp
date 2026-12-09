package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;

public class ServiceUnavailableException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;

    public ServiceUnavailableException(String code, String message) {
        super(HttpStatus.SERVICE_UNAVAILABLE, code, toSlug(code), message, List.of(), List.of());
    }

    public ServiceUnavailableException(String code, String message, Throwable cause) {
        super(HttpStatus.SERVICE_UNAVAILABLE, code, toSlug(code), message, List.of(), List.of(), cause);
    }

    private static String toSlug(String code) {
        return code.toLowerCase(Locale.ROOT).replace('_', '-');
    }
}
