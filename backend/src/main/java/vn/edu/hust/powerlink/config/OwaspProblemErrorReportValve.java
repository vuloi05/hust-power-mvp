package vn.edu.hust.powerlink.config;

import java.io.IOException;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ErrorReportValve;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import vn.edu.hust.powerlink.security.SecurityHeaders;

/**
 * Replaces Tomcat's default HTML error report so pre-filter rejections (e.g., backslash or null byte)
 * emit RFC 9457 JSON and OWASP security headers without leaking server version or HTML error pages.
 */
public final class OwaspProblemErrorReportValve extends ErrorReportValve {

    private static final Logger log = LoggerFactory.getLogger(OwaspProblemErrorReportValve.class);
    private static final int HTTP_ERROR_THRESHOLD = 400;
    private static final String PROBLEM_TYPE_PREFIX = "https://powerlink.hust.edu.vn/problems/";
    private static final String VALIDATION_CODE = "VALIDATION_ERROR";
    private static final String VALIDATION_SLUG = "validation-error";
    private static final String INTERNAL_CODE = "INTERNAL_ERROR";
    private static final String INTERNAL_SLUG = "internal-error";

    public OwaspProblemErrorReportValve() {
        setShowReport(false);
        setShowServerInfo(false);
    }

    @Override
    protected void report(Request request, Response response, Throwable throwable) {
        int statusCode = response.getStatus();
        if (statusCode < HTTP_ERROR_THRESHOLD || response.getContentWritten() > 0) {
            return;
        }
        SecurityHeaders.applyMissing(response);
        if (response.isCommitted()) {
            return;
        }
        try {
            response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            boolean isClientError = statusCode < HttpStatus.INTERNAL_SERVER_ERROR.value();
            String code = isClientError ? VALIDATION_CODE : INTERNAL_CODE;
            String slug = isClientError ? VALIDATION_SLUG : INTERNAL_SLUG;
            String title = isClientError ? "Validation Failed" : "Internal Server Error";
            String detail = isClientError
                    ? "Request path or headers contain invalid characters."
                    : "An unexpected server error occurred.";
            String payload = "{\"type\":\"" + PROBLEM_TYPE_PREFIX + slug
                    + "\",\"title\":\"" + title
                    + "\",\"status\":" + statusCode
                    + ",\"detail\":\"" + detail
                    + "\",\"code\":\"" + code
                    + "\",\"timestamp\":\"" + Instant.now().toString()
                    + "\"}";
            try (PrintWriter writer = response.getReporter()) {
                if (writer != null) {
                    writer.write(payload);
                }
            }
            response.finishResponse();
        } catch (IOException ex) {
            log.debug("Client closed connection while writing error report: {}", ex.getMessage());
        }
    }
}
