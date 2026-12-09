package vn.edu.hust.powerlink.common.exception;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
public class ProblemResponseWriter {

    private static final URI BASE_PROBLEM_URI = URI.create("https://hustpower.id.vn/problems/");
    private static final URI DEFAULT_INSTANCE_URI = URI.create("/");
    private static final String DEFAULT_LANG = "en";

    private final Clock clock;
    private final JsonMapper jsonMapper;

    public ProblemResponseWriter(Clock clock, JsonMapper jsonMapper) {
        this.clock = clock;
        this.jsonMapper = jsonMapper;
    }

    public ProblemDetail buildProblemDetail(
            HttpStatus status,
            String code,
            String typeSlug,
            String customDetail,
            HttpServletRequest request,
            List<FieldViolation> violations,
            List<SuggestedAlternative> suggestedAlternatives
    ) {
        String lang = resolveLanguage(request);
        String detail = (customDetail == null || customDetail.isBlank())
                ? ProblemLocalization.detailFor(code, lang)
                : customDetail;
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(BASE_PROBLEM_URI.resolve(typeSlug));
        problem.setTitle(ProblemLocalization.titleFor(code, lang));
        problem.setInstance(safeUri(request));
        problem.setProperty("code", code);
        problem.setProperty("timestamp", Instant.now(clock).toString());
        if (violations != null && !violations.isEmpty()) {
            problem.setProperty("violations", List.copyOf(violations));
        }
        if (suggestedAlternatives != null && !suggestedAlternatives.isEmpty()) {
            problem.setProperty("suggestedAlternatives", List.copyOf(suggestedAlternatives));
        }
        return problem;
    }

    public void writeProblemResponse(
            HttpServletResponse response,
            HttpServletRequest request,
            HttpStatus status,
            String code,
            String typeSlug
    ) throws IOException {
        ProblemDetail problem = buildProblemDetail(
                status,
                code,
                typeSlug,
                null,
                request,
                List.of(),
                List.of()
        );
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        if (response.getHeader(HttpHeaders.CACHE_CONTROL) == null) {
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        }
        response.getWriter().write(jsonMapper.writeValueAsString(problem));
    }

    public String resolveLanguage(HttpServletRequest request) {
        if (request == null) {
            return DEFAULT_LANG;
        }
        String acceptLanguage = request.getHeader("Accept-Language");
        if (acceptLanguage == null || acceptLanguage.isBlank()) {
            return DEFAULT_LANG;
        }
        String normalized = acceptLanguage.trim().toLowerCase(Locale.ROOT);
        if (normalized.startsWith("vi")) {
            return "vi";
        }
        if (normalized.startsWith("ja")) {
            return "ja";
        }
        return DEFAULT_LANG;
    }

    private URI safeUri(HttpServletRequest request) {
        if (request == null) {
            return DEFAULT_INSTANCE_URI;
        }
        Object errorUriAttr = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);
        String candidate = errorUriAttr instanceof String errorUri && !errorUri.isBlank()
                ? errorUri
                : request.getRequestURI();
        if (candidate == null || candidate.isBlank()) {
            return DEFAULT_INSTANCE_URI;
        }
        try {
            return URI.create(candidate);
        } catch (IllegalArgumentException ex) {
            return DEFAULT_INSTANCE_URI;
        }
    }
}
