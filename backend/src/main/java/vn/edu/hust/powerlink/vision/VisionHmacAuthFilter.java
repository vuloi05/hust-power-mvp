package vn.edu.hust.powerlink.vision;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.security.SecurityHeaders;

public class VisionHmacAuthFilter extends OncePerRequestFilter {

    public static final String HEADER_TIMESTAMP = "X-Vision-Timestamp";
    public static final String HEADER_SIGNATURE = "X-Vision-Signature";
    public static final String HEADER_CAMERA_CODE = "X-Vision-Camera-Code";

    private static final int MAX_BODY_BYTES = 1_048_576;
    private static final int BUFFER_SIZE = 4096;

    private final PowerlinkVisionProperties visionProperties;
    private final ProblemResponseWriter problemResponseWriter;
    private final Clock clock;

    public VisionHmacAuthFilter(
            PowerlinkVisionProperties visionProperties,
            ProblemResponseWriter problemResponseWriter,
            Clock clock
    ) {
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.problemResponseWriter = problemResponseWriter;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !VisionPaths.isInternalVisionPath(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (!visionProperties.hasInternalSecret()) {
            rejectUnauthorized(request, response);
            return;
        }
        String timestampHeader = request.getHeader(HEADER_TIMESTAMP);
        String signatureHeader = request.getHeader(HEADER_SIGNATURE);
        if (timestampHeader == null || timestampHeader.isBlank()
                || signatureHeader == null || signatureHeader.isBlank()) {
            rejectUnauthorized(request, response);
            return;
        }

        byte[] bodyBytes;
        try {
            bodyBytes = readBoundedBody(request.getInputStream());
        } catch (BodyTooLargeException expected) {
            SecurityHeaders.applyMissing(response);
            problemResponseWriter.writeProblemResponse(
                    response,
                    request,
                    HttpStatus.CONTENT_TOO_LARGE,
                    "PAYLOAD_TOO_LARGE",
                    "payload-too-large"
            );
            return;
        }

        boolean valid = VisionHmacSigner.verify(
                visionProperties.internalSecret(),
                timestampHeader,
                signatureHeader,
                bodyBytes,
                Instant.now(clock)
        );
        if (!valid) {
            rejectUnauthorized(request, response);
            return;
        }

        filterChain.doFilter(new CachedBodyRequestWrapper(request, bodyBytes), response);
    }

    private void rejectUnauthorized(HttpServletRequest request, HttpServletResponse response) throws IOException {
        SecurityHeaders.applyMissing(response);
        problemResponseWriter.writeProblemResponse(
                response,
                request,
                HttpStatus.UNAUTHORIZED,
                "UNAUTHORIZED_STAFF",
                "unauthorized-staff"
        );
    }

    private static byte[] readBoundedBody(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[BUFFER_SIZE];
        int total = 0;
        int read = input.read(chunk);
        while (read != -1) {
            total += read;
            if (total > MAX_BODY_BYTES) {
                throw new BodyTooLargeException();
            }
            buffer.write(chunk, 0, read);
            read = input.read(chunk);
        }
        return buffer.toByteArray();
    }

    private static final class BodyTooLargeException extends RuntimeException {
        @java.io.Serial
        private static final long serialVersionUID = 1L;
    }

    private static final class CachedBodyRequestWrapper extends HttpServletRequestWrapper {

        private final byte[] body;

        private CachedBodyRequestWrapper(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream bais = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override
                public boolean isFinished() {
                    return bais.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener readListener) {
                    // Synchronous cached byte stream.
                }

                @Override
                public int read() {
                    return bais.read();
                }

                @Override
                public int read(byte[] b, int off, int len) {
                    return bais.read(b, off, len);
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }
    }
}
