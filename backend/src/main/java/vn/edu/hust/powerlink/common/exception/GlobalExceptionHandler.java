package vn.edu.hust.powerlink.common.exception;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSourceResolvable;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import vn.edu.hust.powerlink.security.SecurityHeaders;

@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    private static final String CODE_VALIDATION = "VALIDATION_ERROR";
    private static final String SLUG_VALIDATION = "validation-error";

    private final ProblemResponseWriter writer;

    public GlobalExceptionHandler(ProblemResponseWriter writer) {
        this.writer = writer;
    }

    @ExceptionHandler(RateLimitExceededException.class)
    public ResponseEntity<ProblemDetail> handleRateLimitExceeded(
            RateLimitExceededException ex,
            HttpServletRequest request
    ) {
        ProblemDetail problem = writer.buildProblemDetail(
                ex.getStatus(),
                ex.getCode(),
                ex.getTypeSlug(),
                null,
                request,
                ex.getViolations(),
                ex.getSuggestedAlternatives()
        );
        return ResponseEntity.status(ex.getStatus())
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.RETRY_AFTER, Long.toString(ex.getRetryAfterSeconds()))
                .header("X-RateLimit-Remaining", "0")
                .body(problem);
    }

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ProblemDetail> handleApiException(
            ApiException ex,
            HttpServletRequest request
    ) {
        ProblemDetail problem = writer.buildProblemDetail(
                ex.getStatus(),
                ex.getCode(),
                ex.getTypeSlug(),
                null,
                request,
                ex.getViolations(),
                ex.getSuggestedAlternatives()
        );
        return problemResponse(ex.getStatus(), problem);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ProblemDetail> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex,
            HttpServletRequest request
    ) {
        List<FieldViolation> violations = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> new FieldViolation(
                        error.getField(),
                        error.getDefaultMessage() == null ? "invalid value" : error.getDefaultMessage()
                ))
                .toList();
        return validationResponse(request, violations);
    }

    @ExceptionHandler(HandlerMethodValidationException.class)
    public ResponseEntity<ProblemDetail> handleMethodValidation(
            HandlerMethodValidationException ex,
            HttpServletRequest request
    ) {
        List<FieldViolation> violations = ex.getParameterValidationResults().stream()
                .flatMap(result -> {
                    String paramName = result.getMethodParameter().getParameterName();
                    String field = paramName == null ? "parameter" : paramName;
                    return result.getResolvableErrors().stream()
                            .map(err -> new FieldViolation(field, resolveMessage(err)));
                })
                .toList();
        return validationResponse(request, violations);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ProblemDetail> handleConstraintViolation(
            ConstraintViolationException ex,
            HttpServletRequest request
    ) {
        List<FieldViolation> violations = ex.getConstraintViolations().stream()
                .map(this::toFieldViolation)
                .toList();
        return validationResponse(request, violations);
    }

    @ExceptionHandler(MissingRequestHeaderException.class)
    public ResponseEntity<ProblemDetail> handleMissingHeader(
            MissingRequestHeaderException ex,
            HttpServletRequest request
    ) {
        return validationResponse(
                request,
                List.of(new FieldViolation(ex.getHeaderName(), "required header is missing"))
        );
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<ProblemDetail> handleMissingParam(
            MissingServletRequestParameterException ex,
            HttpServletRequest request
    ) {
        return validationResponse(
                request,
                List.of(new FieldViolation(ex.getParameterName(), "required parameter is missing"))
        );
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ProblemDetail> handleTypeMismatch(
            MethodArgumentTypeMismatchException ex,
            HttpServletRequest request
    ) {
        return validationResponse(
                request,
                List.of(new FieldViolation(ex.getName(), "invalid parameter format"))
        );
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ProblemDetail> handleMaxUploadSizeExceeded(
            MaxUploadSizeExceededException ex,
            HttpServletRequest request
    ) {
        log.debug("Upload exceeded max size limit: {}", ex.getClass().getSimpleName());
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.CONTENT_TOO_LARGE,
                "PAYLOAD_TOO_LARGE",
                "payload-too-large",
                null,
                request,
                List.of(new FieldViolation("file", "must not exceed 2 MB")),
                List.of()
        );
        return problemResponse(HttpStatus.CONTENT_TOO_LARGE, problem);
    }

    @ExceptionHandler({MultipartException.class, MissingServletRequestPartException.class})
    public ResponseEntity<ProblemDetail> handleMultipartException(
            Exception ex,
            HttpServletRequest request
    ) {
        log.debug("Malformed multipart request: {}", ex.getClass().getSimpleName());
        return validationResponse(
                request,
                List.of(new FieldViolation("file", "valid multipart image file is required"))
        );
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ProblemDetail> handleUnreadableBody(
            HttpMessageNotReadableException ex,
            HttpServletRequest request
    ) {
        log.debug("Malformed JSON request body: {}", ex.getClass().getSimpleName());
        return validationResponse(
                request,
                List.of(new FieldViolation("body", "malformed or unreadable JSON payload"))
        );
    }

    @ExceptionHandler({NoResourceFoundException.class, NoHandlerFoundException.class})
    public void handleNotFound(
            Exception ex,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        log.debug("No resource found: {}", ex.getClass().getSimpleName());
        // Write directly so Accept: text/html never triggers HttpMediaTypeNotAcceptableException (406).
        SecurityHeaders.applyMissing(response);
        writer.writeProblemResponse(
                response,
                request,
                HttpStatus.NOT_FOUND,
                "RESOURCE_NOT_FOUND",
                "resource-not-found"
        );
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public void handleMethodNotSupported(
            HttpRequestMethodNotSupportedException ex,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        log.debug("Unsupported HTTP method: {}", ex.getMethod());
        SecurityHeaders.applyMissing(response);
        Set<HttpMethod> supported = ex.getSupportedHttpMethods();
        if (supported != null && !supported.isEmpty()) {
            String allowHeader = supported.stream()
                    .map(method -> method.name())
                    .sorted()
                    .collect(Collectors.joining(", "));
            response.setHeader(HttpHeaders.ALLOW, allowHeader);
        }
        writer.writeProblemResponse(
                response,
                request,
                HttpStatus.METHOD_NOT_ALLOWED,
                "METHOD_NOT_ALLOWED",
                "method-not-allowed"
        );
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public void handleMediaTypeNotSupported(
            HttpMediaTypeNotSupportedException ex,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        log.debug("Unsupported media type: {}", ex.getContentType());
        // Write directly so incompatible Accept headers never trigger secondary converter negotiation failure.
        SecurityHeaders.applyMissing(response);
        writer.writeProblemResponse(
                response,
                request,
                HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                "UNSUPPORTED_MEDIA_TYPE",
                "unsupported-media-type"
        );
    }

    @ExceptionHandler(HttpMediaTypeNotAcceptableException.class)
    public void handleMediaTypeNotAcceptable(
            HttpMediaTypeNotAcceptableException ex,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        log.debug("Media type not acceptable: {}", ex.getSupportedMediaTypes());
        // Bypass HttpEntityMethodProcessor so Accept: text/html still receives RFC 9457 JSON instead of 500.
        SecurityHeaders.applyMissing(response);
        writer.writeProblemResponse(
                response,
                request,
                HttpStatus.NOT_ACCEPTABLE,
                "NOT_ACCEPTABLE",
                "not-acceptable"
        );
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ProblemDetail> handleAuthentication(
            AuthenticationException ex,
            HttpServletRequest request
    ) {
        log.debug("Authentication failed: {}", ex.getClass().getSimpleName());
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.UNAUTHORIZED,
                "UNAUTHORIZED_STAFF",
                "unauthorized-staff",
                null,
                request,
                List.of(),
                List.of()
        );
        return problemResponse(HttpStatus.UNAUTHORIZED, problem);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ProblemDetail> handleAccessDenied(
            AccessDeniedException ex,
            HttpServletRequest request
    ) {
        log.debug("Access denied: {}", ex.getClass().getSimpleName());
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.FORBIDDEN,
                "FORBIDDEN_STUDENT_SCOPE",
                "forbidden-student-scope",
                null,
                request,
                List.of(),
                List.of()
        );
        return problemResponse(HttpStatus.FORBIDDEN, problem);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ProblemDetail> handleUnexpected(
            Exception ex,
            HttpServletRequest request
    ) {
        // Never leak internal exception messages, stack traces, or SQL details to API callers.
        log.error(
                "Unhandled server exception type={} uri={}",
                ex.getClass().getSimpleName(),
                request.getRequestURI(),
                ex
        );
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "INTERNAL_ERROR",
                "internal-error",
                null,
                request,
                List.of(),
                List.of()
        );
        return problemResponse(HttpStatus.INTERNAL_SERVER_ERROR, problem);
    }

    private ResponseEntity<ProblemDetail> validationResponse(
            HttpServletRequest request,
            List<FieldViolation> violations
    ) {
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.BAD_REQUEST,
                CODE_VALIDATION,
                SLUG_VALIDATION,
                null,
                request,
                violations,
                List.of()
        );
        return problemResponse(HttpStatus.BAD_REQUEST, problem);
    }

    private ResponseEntity<ProblemDetail> problemResponse(HttpStatus status, ProblemDetail body) {
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .cacheControl(CacheControl.noStore())
                .body(body);
    }

    private FieldViolation toFieldViolation(ConstraintViolation<?> violation) {
        String path = violation.getPropertyPath() == null ? "parameter" : violation.getPropertyPath().toString();
        int lastDot = path.lastIndexOf('.');
        String field = lastDot >= 0 ? path.substring(lastDot + 1) : path;
        String message = violation.getMessage() == null ? "invalid value" : violation.getMessage();
        return new FieldViolation(field, message);
    }

    private String resolveMessage(MessageSourceResolvable resolvable) {
        String message = resolvable.getDefaultMessage();
        return message == null || message.isBlank() ? "invalid value" : message;
    }
}
