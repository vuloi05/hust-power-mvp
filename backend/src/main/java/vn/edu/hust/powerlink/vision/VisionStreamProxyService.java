package vn.edu.hust.powerlink.vision;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.security.SecurityHeaders;

@Service
public class VisionStreamProxyService {

    private static final Logger log = LoggerFactory.getLogger(VisionStreamProxyService.class);
    private static final Pattern SAFE_CAMERA_CODE_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,32}$");
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(15);
    private static final String CODE_STREAM_UNAVAILABLE = "VISION_STREAM_UNAVAILABLE";
    private static final String SLUG_STREAM_UNAVAILABLE = "vision-stream-unavailable";

    private final PowerlinkVisionProperties visionProperties;
    private final ProblemResponseWriter problemResponseWriter;
    private final Clock clock;
    private final RestClient restClient;

    public VisionStreamProxyService(
            PowerlinkVisionProperties visionProperties,
            ProblemResponseWriter problemResponseWriter,
            Clock clock
    ) {
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.problemResponseWriter = problemResponseWriter;
        this.clock = clock != null ? clock : Clock.systemUTC();
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(CONNECT_TIMEOUT);
        requestFactory.setReadTimeout(READ_TIMEOUT);
        this.restClient = RestClient.builder()
                .requestFactory(requestFactory)
                .build();
    }

    public void proxyStream(
            VisionRepository.RoomCameraRow camera,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        if (!camera.enabled()
                || camera.sourceKind() != CameraSourceKind.DEMO
                || !visionProperties.hasInternalSecret()
                || !SAFE_CAMERA_CODE_PATTERN.matcher(camera.cameraCode()).matches()) {
            writeServiceUnavailable(request, response);
            return;
        }

        String baseUrl = visionProperties.visionServiceUrl();
        while (baseUrl.endsWith("/")) {
            baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        }
        String encodedCode = URLEncoder.encode(camera.cameraCode(), StandardCharsets.UTF_8);
        URI targetUri = URI.create(baseUrl + "/internal/v1/stream/" + encodedCode);

        String timestamp = Long.toString(Instant.now(clock).toEpochMilli());
        String signature = VisionHmacSigner.signHex(visionProperties.internalSecret(), timestamp, new byte[0]);
        String rangeHeader = request.getHeader(HttpHeaders.RANGE);
        if (rangeHeader != null && !rangeHeader.isBlank()) {
            InputGuards.rejectControlChars(HttpHeaders.RANGE, rangeHeader);
        }

        Boolean streamed;
        try {
            streamed = restClient.get()
                    .uri(targetUri)
                    .headers(headers -> {
                        headers.set(VisionHmacAuthFilter.HEADER_TIMESTAMP, timestamp);
                        headers.set(VisionHmacAuthFilter.HEADER_SIGNATURE, signature);
                        if (rangeHeader != null && !rangeHeader.isBlank()) {
                            headers.set(HttpHeaders.RANGE, rangeHeader.trim());
                        }
                    })
                    .exchange((clientReq, clientRes) -> {
                        int status = clientRes.getStatusCode().value();
                        if (status != HttpStatus.OK.value() && status != HttpStatus.PARTIAL_CONTENT.value()) {
                            log.debug("Vision stream upstream returned status={} for camera={}",
                                    status, camera.cameraCode());
                            return Boolean.FALSE;
                        }
                        response.setStatus(status);
                        response.setContentType("video/mp4");
                        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
                        response.setHeader("Pragma", "no-cache");

                        String acceptRanges = clientRes.getHeaders().getFirst(HttpHeaders.ACCEPT_RANGES);
                        response.setHeader(
                                HttpHeaders.ACCEPT_RANGES,
                                acceptRanges == null || acceptRanges.isBlank() ? "bytes" : acceptRanges
                        );
                        String contentRange = clientRes.getHeaders().getFirst(HttpHeaders.CONTENT_RANGE);
                        if (contentRange != null && !contentRange.isBlank()) {
                            response.setHeader(HttpHeaders.CONTENT_RANGE, contentRange);
                        }
                        long contentLength = clientRes.getHeaders().getContentLength();
                        if (contentLength >= 0L) {
                            response.setHeader(HttpHeaders.CONTENT_LENGTH, Long.toString(contentLength));
                        }

                        try (InputStream body = clientRes.getBody()) {
                            OutputStream out = response.getOutputStream();
                            body.transferTo(out);
                            out.flush();
                        }
                        return Boolean.TRUE;
                    });
        } catch (RuntimeException ex) {
            log.debug("Vision stream upstream unreachable for camera={}: {}", camera.cameraCode(), ex.getMessage());
            streamed = Boolean.FALSE;
        }

        if (!Boolean.TRUE.equals(streamed)) {
            writeServiceUnavailable(request, response);
        }
    }

    private void writeServiceUnavailable(
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        if (response.isCommitted()) {
            return;
        }
        SecurityHeaders.applyMissing(response);
        problemResponseWriter.writeProblemResponse(
                response,
                request,
                HttpStatus.SERVICE_UNAVAILABLE,
                CODE_STREAM_UNAVAILABLE,
                SLUG_STREAM_UNAVAILABLE
        );
    }
}
