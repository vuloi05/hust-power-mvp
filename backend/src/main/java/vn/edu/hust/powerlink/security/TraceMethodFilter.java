package vn.edu.hust.powerlink.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;

/**
 * Rejects HTTP TRACE early in the security filter chain with 405 ProblemDetail,
 * OWASP security headers, and Cache-Control: no-store so container TRACE handling
 * never dispatches to DispatcherType.ERROR without security headers.
 */
public class TraceMethodFilter extends OncePerRequestFilter {

    private static final String NO_STORE_VALUE = "no-store";
    private static final String PRAGMA_NO_CACHE = "no-cache";

    private final ProblemResponseWriter problemResponseWriter;

    public TraceMethodFilter(ProblemResponseWriter problemResponseWriter) {
        this.problemResponseWriter = problemResponseWriter;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (HttpMethod.TRACE.matches(request.getMethod())) {
            SecurityHeaders.applyMissing(response);
            response.setHeader(HttpHeaders.CACHE_CONTROL, NO_STORE_VALUE);
            response.setHeader("Pragma", PRAGMA_NO_CACHE);
            problemResponseWriter.writeProblemResponse(
                    response,
                    request,
                    HttpStatus.METHOD_NOT_ALLOWED,
                    "METHOD_NOT_ALLOWED",
                    "method-not-allowed"
            );
            return;
        }
        filterChain.doFilter(request, response);
    }
}
