package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public abstract class ApiException extends RuntimeException {

    @Serial
    private static final long serialVersionUID = 1L;

    private final HttpStatus status;
    private final String code;
    private final String typeSlug;
    private final transient List<FieldViolation> violations;
    private final transient List<SuggestedAlternative> suggestedAlternatives;

    protected ApiException(
            HttpStatus status,
            String code,
            String typeSlug,
            String message,
            List<FieldViolation> violations,
            List<SuggestedAlternative> suggestedAlternatives
    ) {
        super(message);
        this.status = status;
        this.code = code;
        this.typeSlug = typeSlug;
        this.violations = violations == null ? List.of() : List.copyOf(violations);
        this.suggestedAlternatives = suggestedAlternatives == null
                ? List.of()
                : List.copyOf(suggestedAlternatives);
    }

    protected ApiException(
            HttpStatus status,
            String code,
            String typeSlug,
            String message,
            List<FieldViolation> violations,
            List<SuggestedAlternative> suggestedAlternatives,
            Throwable cause
    ) {
        super(message, cause);
        this.status = status;
        this.code = code;
        this.typeSlug = typeSlug;
        this.violations = violations == null ? List.of() : List.copyOf(violations);
        this.suggestedAlternatives = suggestedAlternatives == null
                ? List.of()
                : List.copyOf(suggestedAlternatives);
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }

    public String getTypeSlug() {
        return typeSlug;
    }

    public List<FieldViolation> getViolations() {
        return violations;
    }

    public List<SuggestedAlternative> getSuggestedAlternatives() {
        return suggestedAlternatives;
    }
}
