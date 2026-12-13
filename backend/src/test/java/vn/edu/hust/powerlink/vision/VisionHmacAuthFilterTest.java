package vn.edu.hust.powerlink.vision;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.ServletException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;

class VisionHmacAuthFilterTest {

    private static final Instant NOW = Instant.parse("2026-12-12T06:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    private static final String SECRET = "vision-test-hmac-secret-at-least-32-chars";

    @Test
    void failsClosedWith401WhenInternalSecretIsBlank() throws ServletException, IOException {
        VisionHmacAuthFilter filter = createFilter("");
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/vision/heartbeat");
        req.setContent("{\"cameraCode\":\"CAM-D4-201\"}".getBytes(StandardCharsets.UTF_8));
        req.addHeader(VisionHmacAuthFilter.HEADER_TIMESTAMP, Long.toString(NOW.toEpochMilli()));
        req.addHeader(VisionHmacAuthFilter.HEADER_SIGNATURE, "0".repeat(64));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, new MockFilterChain());
        assertThat(res.getStatus()).isEqualTo(401);
        assertThat(res.getContentAsString()).contains("UNAUTHORIZED_STAFF");
    }

    @Test
    void rejectsExpiredSkewInvalidSignatureAndTamperedBody() throws ServletException, IOException {
        VisionHmacAuthFilter filter = createFilter(SECRET);
        byte[] body = "{\"cameraCode\":\"CAM-D4-201\"}".getBytes(StandardCharsets.UTF_8);

        // 1. Missing headers
        MockHttpServletRequest missing = new MockHttpServletRequest("POST", "/internal/v1/vision/events");
        missing.setContent(body);
        MockHttpServletResponse missingRes = new MockHttpServletResponse();
        filter.doFilter(missing, missingRes, new MockFilterChain());
        assertThat(missingRes.getStatus()).isEqualTo(401);

        // 2. Skew > 30s
        String staleTs = Long.toString(NOW.minusSeconds(31L).toEpochMilli());
        MockHttpServletRequest stale = new MockHttpServletRequest("POST", "/internal/v1/vision/events");
        stale.setContent(body);
        stale.addHeader(VisionHmacAuthFilter.HEADER_TIMESTAMP, staleTs);
        stale.addHeader(VisionHmacAuthFilter.HEADER_SIGNATURE, VisionHmacSigner.signHex(SECRET, staleTs, body));
        MockHttpServletResponse staleRes = new MockHttpServletResponse();
        filter.doFilter(stale, staleRes, new MockFilterChain());
        assertThat(staleRes.getStatus()).isEqualTo(401);

        // 3. Tampered body
        String validTs = Long.toString(NOW.toEpochMilli());
        MockHttpServletRequest tampered = new MockHttpServletRequest("POST", "/internal/v1/vision/events");
        tampered.setContent("{\"cameraCode\":\"TAMPERED\"}".getBytes(StandardCharsets.UTF_8));
        tampered.addHeader(VisionHmacAuthFilter.HEADER_TIMESTAMP, validTs);
        tampered.addHeader(VisionHmacAuthFilter.HEADER_SIGNATURE, VisionHmacSigner.signHex(SECRET, validTs, body));
        MockHttpServletResponse tamperedRes = new MockHttpServletResponse();
        filter.doFilter(tampered, tamperedRes, new MockFilterChain());
        assertThat(tamperedRes.getStatus()).isEqualTo(401);
    }

    @Test
    void acceptsValidHmacWithSecondsOrMillisAndPreservesBodyForDownstream()
            throws ServletException, IOException {
        VisionHmacAuthFilter filter = createFilter(SECRET);
        String json = "{\"cameraCode\":\"CAM-D4-201\"}";
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        String tsSeconds = Long.toString(NOW.minusSeconds(10L).getEpochSecond());
        String sig = VisionHmacSigner.signHex(SECRET, tsSeconds, body);

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/internal/v1/vision/heartbeat");
        req.setContent(body);
        req.addHeader(VisionHmacAuthFilter.HEADER_TIMESTAMP, tsSeconds);
        req.addHeader(VisionHmacAuthFilter.HEADER_SIGNATURE, sig);
        MockHttpServletResponse res = new MockHttpServletResponse();

        AtomicReference<String> downstreamBody = new AtomicReference<>();
        filter.doFilter(req, res, (servletRequest, servletResponse) -> {
            byte[] read = servletRequest.getInputStream().readAllBytes();
            downstreamBody.set(new String(read, StandardCharsets.UTF_8));
        });

        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(downstreamBody.get()).isEqualTo(json);
    }

    private static VisionHmacAuthFilter createFilter(String secret) {
        PowerlinkVisionProperties props = new PowerlinkVisionProperties(
                true, secret, "http://vision-service:8002", 15L, 120L, 60, 3, 300
        );
        ProblemResponseWriter writer = new ProblemResponseWriter(FIXED_CLOCK, JsonMapper.builder().build());
        return new VisionHmacAuthFilter(props, writer, FIXED_CLOCK);
    }
}
