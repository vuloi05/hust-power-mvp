package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class ForbiddenCounterScopeException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "FORBIDDEN_COUNTER_SCOPE";
    private static final String TYPE_SLUG = "forbidden-counter-scope";

    public ForbiddenCounterScopeException(String message) {
        super(HttpStatus.FORBIDDEN, CODE, TYPE_SLUG, message, List.of(), List.of());
    }
}
