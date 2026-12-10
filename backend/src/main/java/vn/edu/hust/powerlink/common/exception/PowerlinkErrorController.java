package vn.edu.hust.powerlink.common.exception;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.boot.webmvc.error.ErrorController;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.security.SecurityHeaders;

/**
 * Replaces Spring Boot's BasicErrorController so DispatcherType.ERROR dispatches
 * emit RFC 9457 ProblemDetail JSON with all OWASP security headers and Cache-Control: no-store.
 */
@RestController
public class PowerlinkErrorController implements ErrorController {

    private static final String NO_STORE_VALUE = "no-store";
    private static final String PRAGMA_NO_CACHE = "no-cache";

    private final ProblemResponseWriter writer;

    public PowerlinkErrorController(ProblemResponseWriter writer) {
        this.writer = writer;
    }

    @RequestMapping("${spring.web.error.path:${error.path:/error}}")
    public void handleError(HttpServletRequest request, HttpServletResponse response) throws IOException {
        HttpStatus status = resolveStatus(request);
        ProblemMapping mapping = mapStatus(status);
        // HeaderWriterFilter skips DispatcherType.ERROR by default; enforce OWASP headers explicitly.
        SecurityHeaders.applyMissing(response);
        response.setHeader(HttpHeaders.CACHE_CONTROL, NO_STORE_VALUE);
        response.setHeader("Pragma", PRAGMA_NO_CACHE);
        writer.writeProblemResponse(
                response,
                request,
                status,
                mapping.code(),
                mapping.slug()
        );
    }

    private HttpStatus resolveStatus(HttpServletRequest request) {
        Object statusAttr = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        if (statusAttr instanceof Integer statusCode) {
            HttpStatus resolved = HttpStatus.resolve(statusCode);
            if (resolved != null) {
                return resolved;
            }
        }
        if (statusAttr instanceof Number statusNumber) {
            HttpStatus resolved = HttpStatus.resolve(statusNumber.intValue());
            if (resolved != null) {
                return resolved;
            }
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }

    private ProblemMapping mapStatus(HttpStatus status) {
        return switch (status) {
            case BAD_REQUEST -> new ProblemMapping("VALIDATION_ERROR", "validation-error");
            case UNAUTHORIZED -> new ProblemMapping("UNAUTHORIZED_STAFF", "unauthorized-staff");
            case FORBIDDEN -> new ProblemMapping("FORBIDDEN_STUDENT_SCOPE", "forbidden-student-scope");
            case NOT_FOUND -> new ProblemMapping("RESOURCE_NOT_FOUND", "resource-not-found");
            case METHOD_NOT_ALLOWED -> new ProblemMapping("METHOD_NOT_ALLOWED", "method-not-allowed");
            case NOT_ACCEPTABLE -> new ProblemMapping("NOT_ACCEPTABLE", "not-acceptable");
            case UNSUPPORTED_MEDIA_TYPE ->
                    new ProblemMapping("UNSUPPORTED_MEDIA_TYPE", "unsupported-media-type");
            case TOO_MANY_REQUESTS -> new ProblemMapping("RATE_LIMIT_EXCEEDED", "rate-limit-exceeded");
            default -> status.is4xxClientError()
                    ? new ProblemMapping("VALIDATION_ERROR", "validation-error")
                    : new ProblemMapping("INTERNAL_ERROR", "internal-error");
        };
    }

    private record ProblemMapping(String code, String slug) {
    }
}
