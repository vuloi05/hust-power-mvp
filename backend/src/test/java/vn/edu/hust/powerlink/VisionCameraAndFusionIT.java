package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;
import vn.edu.hust.powerlink.vision.RoomVisionEventBroker;
import vn.edu.hust.powerlink.vision.VisionHeartbeatSweeper;
import vn.edu.hust.powerlink.vision.VisionHmacAuthFilter;
import vn.edu.hust.powerlink.vision.VisionHmacSigner;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false",
    "powerlink.time.fixed-instant=2026-12-12T03:00:00Z",
    "powerlink.vision.enabled=true",
    "powerlink.vision.internal-secret=it-vision-hmac-secret-at-least-32-chars!!",
    "powerlink.vision.heartbeat-stale-seconds=15",
    "powerlink.vision.advisory-empty-seconds=120",
    "powerlink.vision.max-sse-per-room=4",
    "powerlink.vision.max-sse-per-user-per-room=2",
    "powerlink.vision.max-sse-total=6"
})
class VisionCameraAndFusionIT {

    private static final String VISION_SECRET = "it-vision-hmac-secret-at-least-32-chars!!";
    private static final byte[] FAKE_MP4_BYTES = buildFakeMp4Bytes();
    private static final AtomicBoolean UPSTREAM_AVAILABLE = new AtomicBoolean(true);
    private static final AtomicInteger UPSTREAM_VALID_HMAC_HITS = new AtomicInteger(0);
    private static HttpServer stubVisionServer;

    @LocalServerPort
    private int port;

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private Clock clock;

    @Autowired
    private VisionHeartbeatSweeper heartbeatSweeper;

    @Autowired
    private RoomVisionEventBroker roomVisionEventBroker;

    @DynamicPropertySource
    static void registerStubVisionServer(DynamicPropertyRegistry registry) throws IOException {
        stubVisionServer = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        stubVisionServer.createContext("/internal/v1/stream/CAM-D4-201", exchange -> {
            String ts = exchange.getRequestHeaders().getFirst(VisionHmacAuthFilter.HEADER_TIMESTAMP);
            String sig = exchange.getRequestHeaders().getFirst(VisionHmacAuthFilter.HEADER_SIGNATURE);
            boolean hmacValid = VisionHmacSigner.verify(
                    VISION_SECRET, ts, sig, new byte[0], Instant.parse("2026-12-12T03:00:00Z")
            );
            if (!hmacValid) {
                exchange.sendResponseHeaders(401, -1);
                exchange.close();
                return;
            }
            UPSTREAM_VALID_HMAC_HITS.incrementAndGet();
            if (!UPSTREAM_AVAILABLE.get()) {
                exchange.sendResponseHeaders(503, -1);
                exchange.close();
                return;
            }
            String range = exchange.getRequestHeaders().getFirst(HttpHeaders.RANGE);
            exchange.getResponseHeaders().set(HttpHeaders.CONTENT_TYPE, "video/mp4");
            exchange.getResponseHeaders().set(HttpHeaders.ACCEPT_RANGES, "bytes");
            if (range != null && range.startsWith("bytes=")) {
                String[] parts = range.substring("bytes=".length()).split("-");
                int start = Integer.parseInt(parts[0]);
                int end = parts.length > 1 && !parts[1].isEmpty()
                        ? Math.min(Integer.parseInt(parts[1]), FAKE_MP4_BYTES.length - 1)
                        : FAKE_MP4_BYTES.length - 1;
                byte[] slice = Arrays.copyOfRange(FAKE_MP4_BYTES, start, end + 1);
                exchange.getResponseHeaders().set(
                        HttpHeaders.CONTENT_RANGE,
                        "bytes " + start + "-" + end + "/" + FAKE_MP4_BYTES.length
                );
                exchange.sendResponseHeaders(206, slice.length);
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(slice);
                }
                return;
            }
            exchange.sendResponseHeaders(200, FAKE_MP4_BYTES.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(FAKE_MP4_BYTES);
            }
        });
        stubVisionServer.start();
        int stubPort = stubVisionServer.getAddress().getPort();
        registry.add("powerlink.vision.vision-service-url", () -> "http://localhost:" + stubPort);
    }

    @AfterAll
    static void stopStubVisionServer() {
        if (stubVisionServer != null) {
            stubVisionServer.stop(0);
        }
    }

    @AfterEach
    void resetVisionAndDeskFixtures() {
        roomVisionEventBroker.shutdown();
        UPSTREAM_AVAILABLE.set(true);
        UPSTREAM_VALID_HMAC_HITS.set(0);
        jdbcTemplate.update("DELETE FROM vision_audit_events");
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code LIKE '20295%'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20295%");
        jdbcTemplate.update("""
                UPDATE room_cameras
                SET source_kind = 'DEMO',
                    enabled = TRUE,
                    blur_enforced = TRUE,
                    health_status = 'OFFLINE',
                    last_heartbeat_at = NULL,
                    loop_epoch_at = NULL,
                    loop_duration_ms = 116000,
                    updated_by = 'system_seed',
                    updated_at = NOW()
                WHERE camera_code = 'CAM-D4-201'
                """);
        jdbcTemplate.update("""
                UPDATE vision_desk_states
                SET monitored = FALSE,
                    vision_status = 'UNMONITORED',
                    confidence = NULL,
                    polygon_json = NULL,
                    last_event_seq = 0,
                    observed_at = NULL,
                    free_since = NULL,
                    advisory_flag = NULL,
                    updated_at = NOW()
                """);
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = CASE WHEN d.has_outlet THEN 'AVAILABLE' ELSE 'NO_OUTLET' END,
                    free_ports = CASE WHEN d.has_outlet THEN d.total_ports ELSE 0 END,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL
                FROM rooms r
                WHERE d.room_id = r.id
                  AND r.code = 'D4-201'
                """);
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = CASE WHEN d.has_outlet THEN 'AVAILABLE' ELSE 'MAINTENANCE' END
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code = 'D4-201'
                """);
        clearCaches();
    }

    @Test
    void enforcesCookieOnlyAuthZeroUrlTokensAndPublicRoomMapFallback() {
        restTestClient.get().uri("/api/v1/rooms/D4-201/camera")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        restTestClient.get().uri("/api/v1/rooms/D4-201/camera/stream")
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.get().uri("/api/v1/rooms/D4-201/events")
                .header(HttpHeaders.ACCEPT, MediaType.TEXT_EVENT_STREAM_VALUE)
                .exchange()
                .expectStatus().isUnauthorized();

        // Stale/invalid session cookie on camera/stream/events must fail 401 while public /map stays 200.
        restTestClient.get().uri("/api/v1/rooms/D4-201/camera")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=invalid.jwt.cookie")
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.get().uri("/api/v1/rooms/D4-201/map")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=invalid.jwt.cookie")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.hasCamera").isEqualTo(true);

        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295001"
        );
        EntityExchangeResult<byte[]> camRes = restTestClient.get().uri("/api/v1/rooms/D4-201/camera")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + studentToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.roomCode").isEqualTo("D4-201")
                .jsonPath("$.cameraCode").isEqualTo("CAM-D4-201")
                .jsonPath("$.hasCamera").isEqualTo(true)
                .jsonPath("$.isDemo").isEqualTo(true)
                .jsonPath("$.streamUrl").isEqualTo("/api/v1/rooms/D4-201/camera/stream")
                .jsonPath("$.serverNow").isNotEmpty()
                .returnResult();

        String camBody = new String(Objects.requireNonNull(camRes.getResponseBody()), StandardCharsets.UTF_8);
        assertThat(camBody).doesNotContain("token").doesNotContain("rtsp://");
    }

    @Test
    void enforcesHmacAuthRejectsStaleEventsAndAppliesAllFiveFusionRulesAcrossEndpoints() {
        String studentA = "20295011";
        String tokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentA);
        Instant now = Instant.now(clock);

        String nonDemoHbPayload = jsonMapper.writeValueAsString(Map.of(
                "cameraCode", "CAM-D4-201",
                "sourceKind", "AUTHORIZED_CAMERA",
                "blurActive", true,
                "observedAt", now.minusSeconds(2L).toString(),
                "loopEpochAt", now.minusSeconds(10L).toString(),
                "loopDurationMs", 85006L
        ));
        postSignedInternal("/internal/v1/vision/heartbeat", nonDemoHbPayload, now)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.applied").isEqualTo(true)
                .jsonPath("$.healthStatus").isEqualTo("DEGRADED");

        // Local DEMO clip uses blurActive=false (no server-side blur) and MUST stay ONLINE.
        String hbPayload = jsonMapper.writeValueAsString(Map.of(
                "cameraCode", "CAM-D4-201",
                "sourceKind", "DEMO",
                "blurActive", false,
                "observedAt", now.toString(),
                "loopEpochAt", now.minusSeconds(10L).toString(),
                "loopDurationMs", 85006L
        ));
        // Unauthenticated / bad HMAC -> 401
        restTestClient.post().uri("/internal/v1/vision/heartbeat")
                .contentType(MediaType.APPLICATION_JSON)
                .body(hbPayload)
                .exchange()
                .expectStatus().isUnauthorized();

        postSignedInternal("/internal/v1/vision/heartbeat", hbPayload, now)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.applied").isEqualTo(true)
                .jsonPath("$.healthStatus").isEqualTo("ONLINE");

        long initialD4BuildingPorts = getD4BuildingAvailablePorts();
        int initialD4201Ports = getRoomSummaryFreePorts("D4-201");

        // Send seq=10: A1 OCCUPIED, A2 FREE, B3 FREE (B3 is NO_OUTLET -> Rule 1 immutable!)
        String seq10 = buildEventsPayload("CAM-D4-201", 10L, now, List.of(
                Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.91,
                        "polygon", List.of(List.of(0.1, 0.1), List.of(0.2, 0.1), List.of(0.2, 0.2))),
                Map.of("deskCode", "A2", "visionStatus", "FREE", "confidence", 0.88),
                Map.of("deskCode", "B3", "visionStatus", "FREE", "confidence", 0.95)
        ));
        postSignedInternal("/internal/v1/vision/events", seq10, now)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.applied").isEqualTo(true)
                .jsonPath("$.appliedCount").isEqualTo(3);

        // Stale seq=9 must be ignored idempotently without reverting A1.
        String staleSeq9 = buildEventsPayload("CAM-D4-201", 9L, now.plusSeconds(1L), List.of(
                Map.of("deskCode", "A1", "visionStatus", "FREE", "confidence", 0.99)
        ));
        postSignedInternal("/internal/v1/vision/events", staleSeq9, now)
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.applied").isEqualTo(false)
                .jsonPath("$.stale").isEqualTo(true);

        // Rule 1, 3, 4 reflected consistently across /map, /rooms, /buildings, nearby, and checkIn!
        EntityExchangeResult<byte[]> mapRes = restTestClient.get().uri("/api/v1/rooms/D4-201/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode mapJson = jsonMapper.readTree(mapRes.getResponseBody());
        JsonNode deskA1 = findDeskNode(mapJson.get("desks"), "A1");
        JsonNode deskA2 = findDeskNode(mapJson.get("desks"), "A2");
        JsonNode deskB3 = findDeskNode(mapJson.get("desks"), "B3");

        assertThat(deskA1.get("status").asString()).isEqualTo("IN_USE");
        assertThat(deskA1.get("freePorts").asInt()).isZero();
        assertThat(deskA1.get("provenance").asString()).isEqualTo("CAMERA");
        assertThat(deskA2.get("status").asString()).isEqualTo("AVAILABLE");
        assertThat(deskA2.get("freePorts").asInt()).isEqualTo(2);
        assertThat(deskA2.get("provenance").asString()).isEqualTo("CAMERA");
        assertThat(deskB3.get("status").asString()).isEqualTo("NO_OUTLET");
        assertThat(deskB3.get("freePorts").asInt()).isZero();

        assertThat(getRoomSummaryFreePorts("D4-201")).isEqualTo(initialD4201Ports - 2);
        assertThat(getD4BuildingAvailablePorts()).isEqualTo(initialD4BuildingPorts - 2);

        // Nearby rooms from D4-102 (floor 1 -> floor 2 D4-201 has floorDelta=1) must reflect reduced ports.
        EntityExchangeResult<byte[]> d4102Res = restTestClient.get().uri("/api/v1/rooms/D4-102/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode d4102Nearby = jsonMapper.readTree(d4102Res.getResponseBody()).get("nearbyAvailableRooms");
        JsonNode d4201Nearby = findRoomInArray(d4102Nearby, "D4-201");
        assertThat(d4201Nearby.get("freePorts").asInt()).isEqualTo(initialD4201Ports - 2);

        // Rule 3: check-in on camera-OCCUPIED desk A1 rejects with 409 NO_FREE_PORTS.
        Long a1DeskId = deskA1.get("id").asLong();
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", studentA, "portCount", 1))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("NO_FREE_PORTS");

        // Rule 2: student checks in on A2 (FREE), camera keeps seeing FREE -> active check-in stays authoritative.
        Long a2DeskId = deskA2.get("id").asLong();
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", studentA, "portCount", 1))
                .exchange()
                .expectStatus().isCreated();

        // Backdate free_since > 120s to test CHECKED_IN_EMPTY_LONG advisory flag without sleep.
        jdbcTemplate.update(
                "UPDATE vision_desk_states SET free_since = ? WHERE desk_id = ?",
                Timestamp.from(now.minusSeconds(130L)),
                a2DeskId
        );
        clearCaches();

        EntityExchangeResult<byte[]> afterCheckInMap = restTestClient.get().uri("/api/v1/rooms/D4-201/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode a2AfterCheckIn = findDeskNode(
                jsonMapper.readTree(afterCheckInMap.getResponseBody()).get("desks"),
                "A2"
        );
        assertThat(a2AfterCheckIn.get("status").asString()).isEqualTo("IN_USE");
        assertThat(a2AfterCheckIn.get("provenance").asString()).isEqualTo("CHECK_IN");
        assertThat(a2AfterCheckIn.get("freePorts").asInt()).isEqualTo(1);
        assertThat(a2AfterCheckIn.get("advisoryFlag").asString()).isEqualTo("CHECKED_IN_EMPTY_LONG");
    }

    @Test
    void concurrentCheckInRaceRespectsCameraOccupiedBlockAndPreventsOversell() throws InterruptedException {
        Instant now = Instant.now(clock);
        String hbPayload = jsonMapper.writeValueAsString(Map.of(
                "cameraCode", "CAM-D4-201",
                "sourceKind", "DEMO",
                "blurActive", true,
                "observedAt", now.toString(),
                "loopEpochAt", now.toString(),
                "loopDurationMs", 32800L
        ));
        postSignedInternal("/internal/v1/vision/heartbeat", hbPayload, now).expectStatus().isOk();

        // 1. Mark A1 OCCUPIED by camera -> 12 concurrent check-ins must all fail with 409.
        String occupiedEvt = buildEventsPayload("CAM-D4-201", 20L, now, List.of(
                Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.92),
                Map.of("deskCode", "A2", "visionStatus", "FREE", "confidence", 0.90)
        ));
        postSignedInternal("/internal/v1/vision/events", occupiedEvt, now).expectStatus().isOk();

        Long a1DeskId = findDeskId("D4-201", "A1");
        Long a2DeskId = findDeskId("D4-201", "A2");

        List<String> tokens = new ArrayList<>();
        List<String> studentCodes = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            String stu = String.format("202951%02d", i);
            studentCodes.add(stu);
            tokens.add(TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, stu));
        }

        List<Integer> occupiedRaceStatuses = runConcurrentCheckInRace(a1DeskId, studentCodes, tokens);
        assertThat(occupiedRaceStatuses).hasSize(12).allSatisfy(code -> assertThat(code).isEqualTo(409));

        // 2. Race 12 concurrent check-ins on FREE 2-port desk A2 -> exactly 2x 201 and 10x 409, free_ports == 0.
        List<Integer> freeRaceStatuses = runConcurrentCheckInRace(a2DeskId, studentCodes, tokens);
        long createdCount = freeRaceStatuses.stream().filter(s -> s == 201).count();
        long conflictCount = freeRaceStatuses.stream().filter(s -> s == 409).count();
        assertThat(createdCount).isEqualTo(2L);
        assertThat(conflictCount).isEqualTo(10L);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, a2DeskId
        )).isZero();
    }

    @Test
    void streamsRangeVideoAndFailsClosed503WhenNonDemoOrDisabledOrUpstreamDown()
            throws IOException, InterruptedException {
        String token = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295031"
        );

        try (HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build()) {
            // 1. Range request 0-9 -> 206 Partial Content
            HttpRequest rangeReq = HttpRequest.newBuilder()
                    .uri(URI.create("http://localhost:" + port + "/api/v1/rooms/D4-201/camera/stream"))
                    .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + token)
                    .header(HttpHeaders.RANGE, "bytes=0-9")
                    .GET()
                    .build();
            HttpResponse<byte[]> rangeRes = httpClient.send(rangeReq, HttpResponse.BodyHandlers.ofByteArray());
            assertThat(rangeRes.statusCode()).isEqualTo(206);
            assertThat(rangeRes.headers().firstValue(HttpHeaders.CONTENT_TYPE)).contains("video/mp4");
            assertThat(rangeRes.headers().firstValue(HttpHeaders.CACHE_CONTROL).orElse("")).contains("no-store");
            assertThat(rangeRes.headers().firstValue(HttpHeaders.CONTENT_DISPOSITION)).isEmpty();
            assertThat(rangeRes.headers().firstValue(HttpHeaders.CONTENT_RANGE).orElse(""))
                    .startsWith("bytes 0-9/");
            assertThat(rangeRes.body()).isEqualTo(Arrays.copyOfRange(FAKE_MP4_BYTES, 0, 10));
            assertThat(UPSTREAM_VALID_HMAC_HITS.get()).isGreaterThanOrEqualTo(1);

            // 2. Upstream down -> 503 fail closed
            UPSTREAM_AVAILABLE.set(false);
            HttpRequest downReq = HttpRequest.newBuilder()
                    .uri(URI.create("http://localhost:" + port + "/api/v1/rooms/D4-201/camera/stream"))
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token)
                    .GET()
                    .build();
            HttpResponse<String> downRes = httpClient.send(downReq, HttpResponse.BodyHandlers.ofString());
            assertThat(downRes.statusCode()).isEqualTo(503);

            // 3. Non-DEMO sourceKind -> 503 fail closed without hitting upstream, heartbeat -> DEGRADED
            UPSTREAM_AVAILABLE.set(true);
            int hitsBeforeNonDemo = UPSTREAM_VALID_HMAC_HITS.get();
            jdbcTemplate.update(
                    "UPDATE room_cameras SET source_kind = 'AUTHORIZED_CAMERA' WHERE camera_code = 'CAM-D4-201'"
            );
            HttpResponse<String> nonDemoRes = httpClient.send(downReq, HttpResponse.BodyHandlers.ofString());
            assertThat(nonDemoRes.statusCode()).isEqualTo(503);
            assertThat(UPSTREAM_VALID_HMAC_HITS.get()).isEqualTo(hitsBeforeNonDemo);

            Instant now = Instant.now(clock);
            String dbNonDemoHb = jsonMapper.writeValueAsString(Map.of(
                    "cameraCode", "CAM-D4-201",
                    "sourceKind", "DEMO",
                    "blurActive", true,
                    "observedAt", now.toString(),
                    "loopEpochAt", now.minusSeconds(5L).toString(),
                    "loopDurationMs", 85006L
            ));
            postSignedInternal("/internal/v1/vision/heartbeat", dbNonDemoHb, now)
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$.applied").isEqualTo(true)
                    .jsonPath("$.healthStatus").isEqualTo("DEGRADED");
        }
    }

    @Test
    void deliversRoomSseEventsEnforcesPerRoomCapsSweepsStaleCamerasAndAdminToggleAudits()
            throws IOException, InterruptedException {
        String tokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295041"
        );
        String tokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295042"
        );
        String tokenC = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295043"
        );
        String adminToken = loginUser("admin_hust", securityProperties.adminBootstrapPassword());
        Instant now = Instant.now(clock);

        try (RoomSseSub subA1 = openRoomSse(tokenA);
             RoomSseSub subA2 = openRoomSse(tokenA);
             RoomSseSub subA3 = openRoomSse(tokenA);
             RoomSseSub subB1 = openRoomSse(tokenB);
             RoomSseSub subB2 = openRoomSse(tokenB)) {

            assertThat(subA1.responseHeaders().firstValue("X-Accel-Buffering")).contains("no");
            assertThat(subA1.responseHeaders().firstValue(HttpHeaders.CACHE_CONTROL).orElse(""))
                    .contains("no-store").contains("no-transform");

            // Same user exceeding per-user-per-room (2) evicts subA1 cleanly.
            JsonNode superseded = subA1.awaitFrame(RoomVisionEventBroker.EVENT_SUPERSEDED, 5);
            assertThat(superseded.get("eventType").asString()).isEqualTo(RoomVisionEventBroker.EVENT_SUPERSEDED);
            assertThat(subA1.awaitClosed(3)).isTrue();
            assertThat(roomVisionEventBroker.activeConnectionCount("D4-201")).isEqualTo(4);

            // Room cap = 4 -> user C must be rejected 429 without evicting A or B.
            restTestClient.get().uri("/api/v1/rooms/D4-201/events")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + tokenC)
                    .header(HttpHeaders.ACCEPT, MediaType.TEXT_EVENT_STREAM_VALUE)
                    .exchange()
                    .expectStatus().isEqualTo(429)
                    .expectHeader().exists(HttpHeaders.RETRY_AFTER)
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");
            assertThat(roomVisionEventBroker.activeConnectionCount("D4-201")).isEqualTo(4);

            // Event ingestion emits vision-desk-update to D4-201 subscribers.
            String evt = buildEventsPayload("CAM-D4-201", 30L, now, List.of(
                    Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.89)
            ));
            postSignedInternal("/internal/v1/vision/events", evt, now).expectStatus().isOk();

            JsonNode deskUpdate = subA3.awaitFrame(RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE, 5);
            assertThat(deskUpdate.get("roomCode").asString()).isEqualTo("D4-201");
            assertThat(deskUpdate.get("overlays").isArray()).isTrue();
            assertThat(subA2.awaitFrame(RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE, 5)
                    .get("roomCode").asString()).isEqualTo("D4-201");
            assertThat(subB1.awaitFrame(RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE, 5)
                    .get("roomCode").asString()).isEqualTo("D4-201");
            assertThat(subB2.awaitFrame(RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE, 5)
                    .get("roomCode").asString()).isEqualTo("D4-201");

            // Stale heartbeat > 15s swept to OFFLINE + UNKNOWN + camera-status-update SSE.
            jdbcTemplate.update(
                    "UPDATE room_cameras SET last_heartbeat_at = ? WHERE camera_code = 'CAM-D4-201'",
                    Timestamp.from(now.minusSeconds(20L))
            );
            assertThat(heartbeatSweeper.sweepOnce()).isEqualTo(1);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT health_status FROM room_cameras WHERE camera_code = 'CAM-D4-201'",
                    String.class
            )).isEqualTo("OFFLINE");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT vds.vision_status FROM vision_desk_states vds "
                            + "JOIN desks d ON d.id = vds.desk_id "
                            + "JOIN rooms r ON r.id = d.room_id "
                            + "WHERE r.code = 'D4-201' AND d.desk_code = 'A1'",
                    String.class
            )).isEqualTo("UNKNOWN");
            JsonNode offlineEvt = subA3.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(offlineEvt.get("healthStatus").asString()).isEqualTo("OFFLINE");

            // Student cannot toggle camera -> 403; Admin toggle writes audit + broadcasts SSE.
            restTestClient.post().uri("/api/v1/admin/cameras/D4-201/toggle")
                    .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("enabled", false, "reason", "Unauthorized attempt"))
                    .exchange()
                    .expectStatus().isForbidden();

            restTestClient.post().uri("/api/v1/admin/cameras/D4-201/toggle")
                    .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("enabled", false, "reason", "Maintenance privacy pause"))
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$.roomCode").isEqualTo("D4-201")
                    .jsonPath("$.enabled").isEqualTo(false)
                    .jsonPath("$.healthStatus").isEqualTo("DISABLED");

            JsonNode disabledEvt = subA3.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(disabledEvt.get("healthStatus").asString()).isEqualTo("DISABLED");
            assertThat(disabledEvt.get("enabled").asBoolean()).isFalse();

            Integer auditCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM vision_audit_events WHERE room_code = 'D4-201' AND action = 'DISABLE'",
                    Integer.class
            );
            assertThat(auditCount).isEqualTo(1);
        }
    }

    @Test
    void cameraOfflineRecoveryAndAdminToggleSyncOverlaysAndEvictAllReadCachesAndEtags()
            throws IOException, InterruptedException {
        String studentToken = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20295051"
        );
        String adminToken = loginUser("admin_hust", securityProperties.adminBootstrapPassword());
        Instant now = Instant.now(clock);

        int baselineRoomFreePorts = getRoomSummaryFreePorts("D4-201");
        long baselineBuildingFreePorts = getD4BuildingAvailablePorts();

        // 1. Bring camera ONLINE and ingest A1=OCCUPIED (2 ports) + A2=FREE; B* stays unmonitored.
        String hbOnlinePayload = jsonMapper.writeValueAsString(Map.of(
                "cameraCode", "CAM-D4-201",
                "sourceKind", "DEMO",
                "blurActive", false,
                "observedAt", now.toString(),
                "loopEpochAt", now.minusSeconds(10L).toString(),
                "loopDurationMs", 85006L
        ));
        postSignedInternal("/internal/v1/vision/heartbeat", hbOnlinePayload, now).expectStatus().isOk();

        String evtOnlinePayload = buildEventsPayload("CAM-D4-201", 40L, now, List.of(
                Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.91,
                        "polygon", List.of(List.of(0.1, 0.2), List.of(0.4, 0.2), List.of(0.4, 0.6))),
                Map.of("deskCode", "A2", "visionStatus", "FREE", "confidence", 0.88,
                        "polygon", List.of(List.of(0.5, 0.2), List.of(0.8, 0.2), List.of(0.8, 0.6)))
        ));
        postSignedInternal("/internal/v1/vision/events", evtOnlinePayload, now).expectStatus().isOk();

        // Warm all read endpoints and capture ONLINE ETags.
        EtaggedJson onlineMap = getJsonWithFreshEtag("/api/v1/rooms/D4-201/map", null);
        EtaggedJson onlineFloor = getJsonWithFreshEtag(
                "/api/v1/rooms/floor-map?buildingCode=D4&floorNumber=2", null
        );
        EtaggedJson onlineRooms = getJsonWithFreshEtag("/api/v1/rooms?buildingCode=D4", null);
        EtaggedJson onlineBuildings = getJsonWithFreshEtag("/api/v1/topology/buildings", null);

        assertThat(findDeskNode(onlineMap.body().get("desks"), "A1").get("status").asString())
                .isEqualTo("IN_USE");
        assertThat(findRoomInArray(onlineRooms.body().get("rooms"), "D4-201").get("freePorts").asInt())
                .isEqualTo(baselineRoomFreePorts - 2);
        assertThat(findBuildingFreePorts(onlineBuildings.body(), "D4"))
                .isEqualTo(baselineBuildingFreePorts - 2);

        try (RoomSseSub sub = openRoomSse(studentToken)) {
            // Flip 1: Sweeper transitions stale camera -> OFFLINE; SSE overlays + cache/ETag must update.
            jdbcTemplate.update(
                    "UPDATE room_cameras SET last_heartbeat_at = ? WHERE camera_code = 'CAM-D4-201'",
                    Timestamp.from(now.minusSeconds(20L))
            );
            assertThat(heartbeatSweeper.sweepOnce()).isEqualTo(1);

            JsonNode offlineEvent = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(offlineEvent.get("healthStatus").asString()).isEqualTo("OFFLINE");
            assertThat(offlineEvent.get("enabled").asBoolean()).isTrue();
            assertUnknownOverlays(offlineEvent.get("overlays"), List.of("A1", "A2"));

            EtaggedJson offlineMap = getJsonWithFreshEtag(
                    "/api/v1/rooms/D4-201/map", onlineMap.etag()
            );
            EtaggedJson offlineFloor = getJsonWithFreshEtag(
                    "/api/v1/rooms/floor-map?buildingCode=D4&floorNumber=2", onlineFloor.etag()
            );
            EtaggedJson offlineRooms = getJsonWithFreshEtag(
                    "/api/v1/rooms?buildingCode=D4", onlineRooms.etag()
            );
            EtaggedJson offlineBuildings = getJsonWithFreshEtag(
                    "/api/v1/topology/buildings", onlineBuildings.etag()
            );

            assertThat(findDeskNode(offlineMap.body().get("desks"), "A1").get("status").asString())
                    .isEqualTo("AVAILABLE");
            assertThat(findDeskNode(offlineMap.body().get("desks"), "A1").get("provenance").asString())
                    .isEqualTo("DEFAULT");
            JsonNode floorRoom = findFloorRoom(offlineFloor.body().get("rooms"), "D4-201");
            assertThat(findDeskNode(floorRoom.get("desks"), "A1").get("status").asString())
                    .isEqualTo("AVAILABLE");
            assertThat(findRoomInArray(offlineRooms.body().get("rooms"), "D4-201").get("freePorts").asInt())
                    .isEqualTo(baselineRoomFreePorts);
            assertThat(findBuildingFreePorts(offlineBuildings.body(), "D4"))
                    .isEqualTo(baselineBuildingFreePorts);

            // Flip 2: Signed heartbeat + event recovers -> ONLINE; camera-status-update carries overlays + evicts.
            String hbRecoverPayload = jsonMapper.writeValueAsString(Map.of(
                    "cameraCode", "CAM-D4-201",
                    "sourceKind", "DEMO",
                    "blurActive", false,
                    "observedAt", now.toString(),
                    "loopEpochAt", now.minusSeconds(2L).toString(),
                    "loopDurationMs", 85006L
            ));
            postSignedInternal("/internal/v1/vision/heartbeat", hbRecoverPayload, now).expectStatus().isOk();

            JsonNode recoverHbEvent = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(recoverHbEvent.get("healthStatus").asString()).isEqualTo("ONLINE");
            assertThat(recoverHbEvent.get("enabled").asBoolean()).isTrue();
            assertThat(recoverHbEvent.get("overlays").isArray()).isTrue();
            assertThat(recoverHbEvent.get("overlays").size()).isGreaterThanOrEqualTo(2);

            String evtRecoverPayload = buildEventsPayload("CAM-D4-201", 41L, now, List.of(
                    Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.93),
                    Map.of("deskCode", "A2", "visionStatus", "FREE", "confidence", 0.89)
            ));
            postSignedInternal("/internal/v1/vision/events", evtRecoverPayload, now).expectStatus().isOk();
            sub.awaitFrame(RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE, 5);

            EtaggedJson recoveredMap = getJsonWithFreshEtag(
                    "/api/v1/rooms/D4-201/map", offlineMap.etag()
            );
            EtaggedJson recoveredRooms = getJsonWithFreshEtag(
                    "/api/v1/rooms?buildingCode=D4", offlineRooms.etag()
            );
            EtaggedJson recoveredBuildings = getJsonWithFreshEtag(
                    "/api/v1/topology/buildings", offlineBuildings.etag()
            );
            assertThat(findDeskNode(recoveredMap.body().get("desks"), "A1").get("status").asString())
                    .isEqualTo("IN_USE");
            assertThat(findRoomInArray(recoveredRooms.body().get("rooms"), "D4-201").get("freePorts").asInt())
                    .isEqualTo(baselineRoomFreePorts - 2);
            assertThat(findBuildingFreePorts(recoveredBuildings.body(), "D4"))
                    .isEqualTo(baselineBuildingFreePorts - 2);

            // Flip 3a: ADMIN toggle DISABLED while heartbeat fresh -> UNKNOWN overlays, fail-closed ingest, evict.
            postAdminToggle(adminToken, false, "Privacy disable");
            JsonNode disabledEvent = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(disabledEvent.get("healthStatus").asString()).isEqualTo("DISABLED");
            assertThat(disabledEvent.get("enabled").asBoolean()).isFalse();
            assertUnknownOverlays(disabledEvent.get("overlays"), List.of("A1", "A2"));

            String evtWhileDisabled = buildEventsPayload("CAM-D4-201", 42L, now, List.of(
                    Map.of("deskCode", "A1", "visionStatus", "OCCUPIED", "confidence", 0.99)
            ));
            postSignedInternal("/internal/v1/vision/events", evtWhileDisabled, now).expectStatus().isOk();

            byte[] camWhileDisabledBytes = restTestClient.get().uri("/api/v1/rooms/D4-201/camera")
                    .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + studentToken)
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .returnResult()
                    .getResponseBody();
            JsonNode camWhileDisabled = jsonMapper.readTree(camWhileDisabledBytes);
            assertThat(camWhileDisabled.get("enabled").asBoolean()).isFalse();
            assertThat(camWhileDisabled.get("healthStatus").asString()).isEqualTo("DISABLED");
            assertUnknownOverlays(camWhileDisabled.get("overlays"), List.of("A1", "A2"));

            EtaggedJson disabledRooms = getJsonWithFreshEtag(
                    "/api/v1/rooms?buildingCode=D4", recoveredRooms.etag()
            );
            EtaggedJson disabledBuildings = getJsonWithFreshEtag(
                    "/api/v1/topology/buildings", recoveredBuildings.etag()
            );
            assertThat(findRoomInArray(disabledRooms.body().get("rooms"), "D4-201").get("freePorts").asInt())
                    .isEqualTo(baselineRoomFreePorts);
            assertThat(findBuildingFreePorts(disabledBuildings.body(), "D4"))
                    .isEqualTo(baselineBuildingFreePorts);

            // Flip 3b: ADMIN toggle back ON while heartbeat fresh -> ONLINE + live overlays + cache eviction.
            postAdminToggle(adminToken, true, "Re-enable fresh camera");
            JsonNode reEnabledEvent = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(reEnabledEvent.get("healthStatus").asString()).isEqualTo("ONLINE");
            assertThat(reEnabledEvent.get("enabled").asBoolean()).isTrue();
            assertThat(reEnabledEvent.get("overlays").isArray()).isTrue();
            assertThat(reEnabledEvent.get("overlays").size()).isGreaterThanOrEqualTo(2);
            JsonNode reEnabledA1 = findDeskNode(reEnabledEvent.get("overlays"), "A1");
            assertThat(reEnabledA1.get("visionStatus").asString()).isEqualTo("OCCUPIED");

            EtaggedJson reEnabledRooms = getJsonWithFreshEtag(
                    "/api/v1/rooms?buildingCode=D4", disabledRooms.etag()
            );
            assertThat(findRoomInArray(reEnabledRooms.body().get("rooms"), "D4-201").get("freePorts").asInt())
                    .isEqualTo(baselineRoomFreePorts - 2);

            // Flip 3c: ADMIN toggle DISABLED -> stale heartbeat -> toggle ON -> OFFLINE + UNKNOWN -> heartbeat ONLINE.
            postAdminToggle(adminToken, false, "Disable before stale");
            sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            jdbcTemplate.update(
                    "UPDATE room_cameras SET last_heartbeat_at = ? WHERE camera_code = 'CAM-D4-201'",
                    Timestamp.from(now.minusSeconds(25L))
            );
            postAdminToggle(adminToken, true, "Enable while stale");
            JsonNode enabledWhileStale = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(enabledWhileStale.get("healthStatus").asString()).isEqualTo("OFFLINE");
            assertThat(enabledWhileStale.get("enabled").asBoolean()).isTrue();
            assertUnknownOverlays(enabledWhileStale.get("overlays"), List.of("A1", "A2"));

            postSignedInternal("/internal/v1/vision/heartbeat", hbRecoverPayload, now).expectStatus().isOk();
            JsonNode recoveredAfterStale = sub.awaitFrame(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE, 5);
            assertThat(recoveredAfterStale.get("healthStatus").asString()).isEqualTo("ONLINE");
            assertThat(recoveredAfterStale.get("overlays").size()).isGreaterThanOrEqualTo(2);
        }
    }

    private void postAdminToggle(String adminToken, boolean enabled, String reason) {
        restTestClient.post().uri("/api/v1/admin/cameras/D4-201/toggle")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("enabled", enabled, "reason", reason))
                .exchange()
                .expectStatus().isOk();
    }

    private EtaggedJson getJsonWithFreshEtag(String uri, String previousEtag) {
        RestTestClient.RequestHeadersSpec<?> spec = restTestClient.get().uri(uri);
        if (previousEtag != null) {
            spec = spec.header(HttpHeaders.IF_NONE_MATCH, previousEtag);
        }
        EntityExchangeResult<byte[]> result = spec.exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .returnResult();
        String nextEtag = result.getResponseHeaders().getETag();
        if (previousEtag != null) {
            assertThat(nextEtag).isNotEqualTo(previousEtag);
        }
        return new EtaggedJson(nextEtag, jsonMapper.readTree(result.getResponseBody()));
    }

    private static void assertUnknownOverlays(JsonNode overlays, List<String> monitoredCodes) {
        assertThat(overlays).isNotNull();
        assertThat(overlays.isArray()).isTrue();
        assertThat(overlays.size()).isGreaterThanOrEqualTo(monitoredCodes.size() + 1);
        boolean sawUnmonitored = false;
        for (JsonNode item : overlays) {
            String deskCode = item.get("deskCode").asString();
            if (monitoredCodes.contains(deskCode)) {
                assertThat(item.get("monitored").asBoolean()).isTrue();
                assertThat(item.get("visionStatus").asString()).isEqualTo("UNKNOWN");
                assertThat(item.get("confidence").isNull()).isTrue();
                assertThat(item.get("observedAt").isNull()).isTrue();
                assertThat(item.get("effectiveStatus").asString()).isEqualTo("AVAILABLE");
                assertThat(item.get("provenance").asString()).isEqualTo("DEFAULT");
            } else {
                sawUnmonitored = true;
                assertThat(item.get("visionStatus").asString()).isEqualTo("UNMONITORED");
                assertThat(item.get("confidence").isNull()).isTrue();
            }
        }
        assertThat(sawUnmonitored).isTrue();
    }

    private static JsonNode findFloorRoom(JsonNode rooms, String roomCode) {
        for (JsonNode entry : rooms) {
            if (roomCode.equals(entry.get("room").get("code").asString())) {
                return entry;
            }
        }
        throw new AssertionError("Floor room not found: " + roomCode);
    }

    private static long findBuildingFreePorts(JsonNode buildings, String buildingCode) {
        for (JsonNode b : buildings) {
            if (buildingCode.equals(b.get("code").asString())) {
                return b.get("availablePortsCount").asLong();
            }
        }
        throw new AssertionError("Building not found: " + buildingCode);
    }

    private record EtaggedJson(String etag, JsonNode body) {
    }

    private RestTestClient.ResponseSpec postSignedInternal(String path, String jsonBody, Instant timestampNow) {
        String ts = Long.toString(timestampNow.toEpochMilli());
        String sig = VisionHmacSigner.signHex(VISION_SECRET, ts, jsonBody.getBytes(StandardCharsets.UTF_8));
        return restTestClient.post().uri(path)
                .header(VisionHmacAuthFilter.HEADER_TIMESTAMP, ts)
                .header(VisionHmacAuthFilter.HEADER_SIGNATURE, sig)
                .header(VisionHmacAuthFilter.HEADER_CAMERA_CODE, "CAM-D4-201")
                .contentType(MediaType.APPLICATION_JSON)
                .body(jsonBody)
                .exchange();
    }

    private String buildEventsPayload(
            String cameraCode,
            long eventSeq,
            Instant observedAt,
            List<Map<String, Object>> items
    ) {
        return jsonMapper.writeValueAsString(Map.of(
                "cameraCode", cameraCode,
                "eventSeq", eventSeq,
                "observedAt", observedAt.toString(),
                "loopEpochAt", observedAt.minusSeconds(5L).toString(),
                "loopDurationMs", 32800L,
                "items", items
        ));
    }

    private List<Integer> runConcurrentCheckInRace(
            long deskId,
            List<String> studentCodes,
            List<String> tokens
    ) throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(tokens.size());
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> futures = new ArrayList<>();
        try (SimpleAsyncTaskExecutor raceExecutor = new SimpleAsyncTaskExecutor("vision-checkin-race-");
             HttpClient httpClient = HttpClient.newBuilder().executor(raceExecutor).build()) {
            raceExecutor.setVirtualThreads(true);
            for (int i = 0; i < tokens.size(); i++) {
                String token = tokens.get(i);
                String studentCode = studentCodes.get(i);
                futures.add(CompletableFuture.supplyAsync(() -> {
                    ready.countDown();
                    try {
                        if (!go.await(5, TimeUnit.SECONDS)) {
                            throw new IllegalStateException("Race latch timeout");
                        }
                        String body = jsonMapper.writeValueAsString(Map.of(
                                "studentCode", studentCode,
                                "portCount", 1
                        ));
                        HttpRequest req = HttpRequest.newBuilder()
                                .uri(URI.create("http://localhost:" + port + "/api/v1/desks/" + deskId + "/check-in"))
                                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token)
                                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                                .POST(HttpRequest.BodyPublishers.ofString(body))
                                .build();
                        return httpClient.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
                    } catch (IOException | InterruptedException ex) {
                        throw new IllegalStateException("Concurrent check-in failed", ex);
                    }
                }, raceExecutor));
            }
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            return futures.stream().map(future -> future.join()).toList();
        }
    }

    private int getRoomSummaryFreePorts(String roomCode) {
        byte[] body = restTestClient.get().uri("/api/v1/rooms?buildingCode=D4")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode rooms = jsonMapper.readTree(body).get("rooms");
        return findRoomInArray(rooms, roomCode).get("freePorts").asInt();
    }

    private long getD4BuildingAvailablePorts() {
        byte[] body = restTestClient.get().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode buildings = jsonMapper.readTree(body);
        for (JsonNode b : buildings) {
            if ("D4".equals(b.get("code").asString())) {
                return b.get("availablePortsCount").asLong();
            }
        }
        throw new AssertionError("D4 building not found");
    }

    private Long findDeskId(String roomCode, String deskCode) {
        return Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = ? AND d.desk_code = ?",
                Long.class,
                roomCode,
                deskCode
        ));
    }

    private static JsonNode findDeskNode(JsonNode desks, String deskCode) {
        for (JsonNode desk : desks) {
            if (deskCode.equals(desk.get("deskCode").asString())) {
                return desk;
            }
        }
        throw new AssertionError("Desk not found: " + deskCode);
    }

    private static JsonNode findRoomInArray(JsonNode rooms, String roomCode) {
        for (JsonNode room : rooms) {
            if (roomCode.equals(room.get("code").asString())) {
                return room;
            }
        }
        throw new AssertionError("Room not found: " + roomCode);
    }

    private String loginUser(String username, String password) {
        byte[] res = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(res).get("token").asString();
    }

    private RoomSseSub openRoomSse(String bearerToken) throws IOException, InterruptedException {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/rooms/D4-201/events"))
                .header(HttpHeaders.ACCEPT, MediaType.TEXT_EVENT_STREAM_VALUE)
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + bearerToken)
                .GET()
                .build();
        HttpResponse<InputStream> response = client.send(req, HttpResponse.BodyHandlers.ofInputStream());
        assertThat(response.statusCode()).isEqualTo(200);
        return new RoomSseSub(client, response, jsonMapper);
    }

    private void clearCaches() {
        for (String cacheName : List.of(CacheNames.BUILDINGS, CacheNames.ROOMS)) {
            Cache cache = cacheManager.getCache(cacheName);
            if (cache != null) {
                cache.clear();
            }
        }
    }

    private static byte[] buildFakeMp4Bytes() {
        byte[] bytes = new byte[64];
        for (int i = 0; i < bytes.length; i++) {
            bytes[i] = (byte) (i & 0xFF);
        }
        return bytes;
    }

    private static final class RoomSseSub implements AutoCloseable {

        private final HttpClient client;
        private final InputStream stream;
        private final java.net.http.HttpHeaders headers;
        private final JsonMapper jsonMapper;
        private final SimpleAsyncTaskExecutor executor;
        private final BlockingQueue<SseFrame> frames = new LinkedBlockingQueue<>();
        private final CountDownLatch closedLatch = new CountDownLatch(1);
        private final AtomicBoolean closed = new AtomicBoolean(false);
        private final Future<?> readerTask;

        private RoomSseSub(
                HttpClient client,
                HttpResponse<InputStream> response,
                JsonMapper jsonMapper
        ) {
            this.client = client;
            this.stream = response.body();
            this.headers = response.headers();
            this.jsonMapper = jsonMapper;
            this.executor = new SimpleAsyncTaskExecutor("vision-sse-sub-");
            this.executor.setVirtualThreads(true);
            this.readerTask = this.executor.submit(this::readLoop);
        }

        private void readLoop() {
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String currentEvent = null;
                StringBuilder dataBuf = new StringBuilder();
                while (!closed.get()) {
                    String line = reader.readLine();
                    if (line == null) {
                        break;
                    }
                    if (line.isEmpty()) {
                        if (!dataBuf.isEmpty()) {
                            JsonNode parsed = jsonMapper.readTree(dataBuf.toString());
                            frames.add(new SseFrame(currentEvent, parsed));
                        }
                        currentEvent = null;
                        dataBuf.setLength(0);
                    } else if (line.startsWith("event:")) {
                        currentEvent = line.substring(6).trim();
                    } else if (line.startsWith("data:")) {
                        String payload = line.substring(5);
                        dataBuf.append(payload.startsWith(" ") ? payload.substring(1) : payload);
                    }
                }
            } catch (IOException expected) {
                // Closed cleanly.
            } finally {
                closed.set(true);
                closedLatch.countDown();
            }
        }

        java.net.http.HttpHeaders responseHeaders() {
            return headers;
        }

        JsonNode awaitFrame(String expectedEventName, long timeoutSeconds) throws InterruptedException {
            long deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(timeoutSeconds);
            while (System.nanoTime() < deadlineNanos) {
                long remainingMs = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime());
                SseFrame frame = frames.poll(Math.max(1L, remainingMs), TimeUnit.MILLISECONDS);
                if (frame != null && Objects.equals(expectedEventName, frame.eventName())) {
                    return frame.data();
                }
            }
            throw new AssertionError("Timed out waiting for SSE frame " + expectedEventName);
        }

        boolean awaitClosed(long timeoutSeconds) throws InterruptedException {
            return closedLatch.await(timeoutSeconds, TimeUnit.SECONDS) && closed.get();
        }

        @Override
        public void close() throws IOException {
            closed.set(true);
            stream.close();
            readerTask.cancel(true);
            executor.close();
            client.close();
        }
    }

    private record SseFrame(String eventName, JsonNode data) {
    }
}
