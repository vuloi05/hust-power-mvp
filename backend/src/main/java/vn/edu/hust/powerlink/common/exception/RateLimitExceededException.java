package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class RateLimitExceededException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "RATE_LIMIT_EXCEEDED";
    private static final String TYPE_SLUG = "rate-limit-exceeded";

    private final long retryAfterSeconds;

    public RateLimitExceededException(String message) {
        this(message, 1L);
    }

    public RateLimitExceededException(String message, long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, CODE, TYPE_SLUG, message, List.of(), List.of());
        this.retryAfterSeconds = Math.max(1L, retryAfterSeconds);
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
