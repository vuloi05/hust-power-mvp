package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;

public class ConflictException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;

    public ConflictException(String code, String message) {
        super(HttpStatus.CONFLICT, code, toSlug(code), message, List.of(), List.of());
    }

    public ConflictException(
            String code,
            String message,
            List<SuggestedAlternative> suggestedAlternatives
    ) {
        super(HttpStatus.CONFLICT, code, toSlug(code), message, List.of(), suggestedAlternatives);
    }

    private static String toSlug(String code) {
        return code.toLowerCase(Locale.ROOT).replace('_', '-');
    }
}
