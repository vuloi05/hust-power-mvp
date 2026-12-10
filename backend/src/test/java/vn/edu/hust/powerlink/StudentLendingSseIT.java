package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.lending.StudentLendingEventBroker;
import vn.edu.hust.powerlink.scheduler.HoldExpirySweeper;
import vn.edu.hust.powerlink.scheduler.OverdueLoanSweeper;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false"
})
class StudentLendingSseIT {

    private static final String STUDENT_A = "20291001";
    private static final String STUDENT_B = "20291002";
    private static final String STUDENT_C = "20291003";
    private static final String STUDENT_D = "20291004";
    private static final String STUDENT_E = "20291005";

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
    private HoldExpirySweeper holdExpirySweeper;

    @Autowired
    private OverdueLoanSweeper overdueLoanSweeper;

    @Autowired
    private StudentLendingEventBroker eventBroker;

    @AfterEach
    void cleanup() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '20291%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '20291%'");
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 6, total_batteries = 10, "
                        + "available_extension_cords = 5, total_extension_cords = 8 WHERE code = 'D9-T1'"
        );
        jdbcTemplate.update("""
                UPDATE battery_units bu
                SET status = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= 6 THEN 'AVAILABLE'
                        ELSE 'CHARGING'
                    END,
                    charge_percent = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= 6 THEN 100
                        ELSE 65
                    END
                FROM lending_counters lc
                WHERE bu.counter_id = lc.id
                  AND lc.code = 'D9-T1'
                """);
        Cache countersCache = cacheManager.getCache(CacheNames.COUNTERS);
        if (countersCache != null) {
            countersCache.clear();
        }
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20291%");
    }

    @Test
    void enforcesAuthRbacAndStreamingHeadersOnSseEndpoint() {
        restTestClient.get().uri("/api/v1/me/lending/events")
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("UNAUTHORIZED_STAFF");

        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());
        restTestClient.get().uri("/api/v1/me/lending/events")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");
    }

    @Test
    void deliversPostCommitEventsToTargetStudentAcrossHoldCheckoutExtendSwapReturnAndIsolatesOthers()
            throws IOException, InterruptedException {
        String tokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String tokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );
        long d9Id = queryCounterId("D9-T1");
        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());

        try (SseSubscription subA = openSseSubscription(tokenA);
             SseSubscription subB = openSseSubscription(tokenB)) {

            assertThat(subA.responseHeaders().firstValue("X-Accel-Buffering")).contains("no");
            String cacheControl = subA.responseHeaders().firstValue(HttpHeaders.CACHE_CONTROL).orElse("");
            assertThat(cacheControl).contains("no-store").contains("no-transform");

            EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "studentCode", STUDENT_A, "needExtensionCord", true))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            JsonNode holdJson = jsonMapper.readTree(holdRes.getResponseBody());
            long holdId = holdJson.get("holdId").asLong();
            String qrPayload = holdJson.get("qrPayload").asString();

            JsonNode holdCreatedEvt = subA.awaitEvent("HOLD_CREATED", 5);
            assertThat(holdCreatedEvt.get("studentCode").asString()).isEqualTo(STUDENT_A);
            assertThat(holdCreatedEvt.get("holdId").asLong()).isEqualTo(holdId);
            assertThat(subB.pollEvent(300)).isNull();

            // Verify staffHolds includes studentName & checkout-preview returns suggested battery unit.
            restTestClient.get().uri("/api/v1/staff/holds?counterId=" + d9Id)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$[0].studentCode").isEqualTo(STUDENT_A)
                    .jsonPath("$[0].studentName").isEqualTo("Test Student " + STUDENT_A);

            EntityExchangeResult<byte[]> previewRes = restTestClient.get()
                    .uri("/api/v1/staff/checkout-preview?counterId=" + d9Id
                            + "&studentCodeOrQr=" + qrPayload + "&holdId=" + holdId)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$.studentCode").isEqualTo(STUDENT_A)
                    .jsonPath("$.studentName").isEqualTo("Test Student " + STUDENT_A)
                    .jsonPath("$.holdId").isEqualTo(holdId)
                    .jsonPath("$.suggestedBatterySerial").isNotEmpty()
                    .jsonPath("$.needExtensionCord").isEqualTo(true)
                    .returnResult();
            JsonNode previewJson = jsonMapper.readTree(previewRes.getResponseBody());
            long suggestedUnitId = previewJson.get("suggestedBatteryUnitId").asLong();
            String suggestedSerial = previewJson.get("suggestedBatterySerial").asString();

            // Checkout using suggestedUnitId -> triggers LOAN_CHECKED_OUT with pinned battery serial.
            EntityExchangeResult<byte[]> checkoutRes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of(
                            "studentCodeOrQr", qrPayload,
                            "counterId", d9Id,
                            "holdId", holdId,
                            "needExtensionCord", true,
                            "expectedBatteryUnitId", suggestedUnitId
                    ))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .jsonPath("$.batterySerial").isEqualTo(suggestedSerial)
                    .returnResult();
            long loanId = jsonMapper.readTree(checkoutRes.getResponseBody()).get("loanId").asLong();

            JsonNode checkedOutEvt = subA.awaitEvent("LOAN_CHECKED_OUT", 5);
            assertThat(checkedOutEvt.get("loanId").asLong()).isEqualTo(loanId);
            assertThat(checkedOutEvt.get("batterySerial").asString()).isEqualTo(suggestedSerial);
            assertThat(subB.pollEvent(250)).isNull();

            // Move due_at inside 5-min window and extend -> LOAN_EXTENDED.
            jdbcTemplate.update(
                    "UPDATE power_loans SET due_at = ? WHERE id = ?",
                    Timestamp.from(clock.instant().plusSeconds(240L)),
                    loanId
            );
            restTestClient.post().uri("/api/v1/loans/" + loanId + "/extend")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("studentCode", STUDENT_A, "extendMinutes", 30))
                    .exchange()
                    .expectStatus().isOk();

            JsonNode extendedEvt = subA.awaitEvent("LOAN_EXTENDED", 5);
            assertThat(extendedEvt.get("loanId").asLong()).isEqualTo(loanId);

            // Swap -> LOAN_SWAPPED with new battery serial.
            EntityExchangeResult<byte[]> swapRes = restTestClient.post()
                    .uri("/api/v1/staff/loans/" + loanId + "/swap")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "returnedUnitStatus", "CHARGING"))
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .returnResult();
            String swappedSerial = jsonMapper.readTree(swapRes.getResponseBody()).get("batterySerial").asString();
            JsonNode swappedEvt = subA.awaitEvent("LOAN_SWAPPED", 5);
            assertThat(swappedEvt.get("batterySerial").asString()).isEqualTo(swappedSerial);

            // Return -> LOAN_RETURNED.
            restTestClient.post().uri("/api/v1/staff/loans/" + loanId + "/return")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id))
                    .exchange()
                    .expectStatus().isOk();

            JsonNode returnedEvt = subA.awaitEvent("LOAN_RETURNED", 5);
            assertThat(returnedEvt.get("loanId").asLong()).isEqualTo(loanId);
            assertThat(subB.pollEvent(250)).isNull();
        }
    }

    @Test
    void staffCancelHoldAndSweepersEmitPostCommitSseEvents() throws IOException, InterruptedException {
        String tokenC = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_C
        );
        long d9Id = queryCounterId("D9-T1");
        String staffD9 = loginUser("staff_d9", securityProperties.staffBootstrapPassword());
        String staffTc = loginUser("staff_tc", securityProperties.staffBootstrapPassword());

        try (SseSubscription subC = openSseSubscription(tokenC)) {
            EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenC)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "studentCode", STUDENT_C, "needExtensionCord", true))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            long holdId = jsonMapper.readTree(holdRes.getResponseBody()).get("holdId").asLong();
            subC.awaitEvent("HOLD_CREATED", 5);

            // Wrong counter staff cannot cancel -> 403 FORBIDDEN_COUNTER_SCOPE.
            restTestClient.post().uri("/api/v1/staff/holds/" + holdId + "/cancel")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffTc)
                    .exchange()
                    .expectStatus().isForbidden()
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("FORBIDDEN_COUNTER_SCOPE");

            // Assigned staff cancels -> 200 CANCELLED + stock restored + HOLD_CANCELLED SSE event.
            restTestClient.post().uri("/api/v1/staff/holds/" + holdId + "/cancel")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffD9)
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$.status").isEqualTo("CANCELLED");

            JsonNode cancelledEvt = subC.awaitEvent("HOLD_CANCELLED", 5);
            assertThat(cancelledEvt.get("holdId").asLong()).isEqualTo(holdId);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT available_batteries FROM lending_counters WHERE id = ?", Integer.class, d9Id
            )).isEqualTo(6);

            // Second cancel fails with 409 INVALID_STATE_TRANSITION.
            restTestClient.post().uri("/api/v1/staff/holds/" + holdId + "/cancel")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffD9)
                    .exchange()
                    .expectStatus().isEqualTo(409)
                    .expectBody()
                    .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

            // Sweeper HOLD_EXPIRED event.
            EntityExchangeResult<byte[]> holdRes2 = restTestClient.post().uri("/api/v1/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenC)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "studentCode", STUDENT_C, "needExtensionCord", false))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            long expiringHoldId = jsonMapper.readTree(holdRes2.getResponseBody()).get("holdId").asLong();
            subC.awaitEvent("HOLD_CREATED", 5);

            jdbcTemplate.update(
                    "UPDATE power_holds SET held_at = ?, expires_at = ? WHERE id = ?",
                    Timestamp.from(clock.instant().minusSeconds(600L)),
                    Timestamp.from(clock.instant().minusSeconds(60L)),
                    expiringHoldId
            );
            assertThat(holdExpirySweeper.sweepOnce()).isEqualTo(1);
            JsonNode expiredEvt = subC.awaitEvent("HOLD_EXPIRED", 5);
            assertThat(expiredEvt.get("holdId").asLong()).isEqualTo(expiringHoldId);

            // Sweeper LOAN_OVERDUE event.
            EntityExchangeResult<byte[]> loanRes = restTestClient.post().uri("/api/v1/staff/loans/checkout")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffD9)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("studentCodeOrQr", STUDENT_C, "counterId", d9Id))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            long loanId = jsonMapper.readTree(loanRes.getResponseBody()).get("loanId").asLong();
            subC.awaitEvent("LOAN_CHECKED_OUT", 5);

            jdbcTemplate.update(
                    "UPDATE power_loans SET checked_out_at = ?, due_at = ? WHERE id = ?",
                    Timestamp.from(clock.instant().minusSeconds(7200L)),
                    Timestamp.from(clock.instant().minusSeconds(120L)),
                    loanId
            );
            assertThat(overdueLoanSweeper.sweepOnce()).isEqualTo(1);
            JsonNode overdueEvt = subC.awaitEvent("LOAN_OVERDUE", 5);
            assertThat(overdueEvt.get("loanId").asLong()).isEqualTo(loanId);
        }
    }

    @Test
    void concurrentTwoStaffCheckoutAllowsOnlyOneSuccessAndEnforcesThreeEmitterCapPerStudent()
            throws IOException, InterruptedException {
        String tokenD = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_D
        );
        long d9Id = queryCounterId("D9-T1");
        String adminToken = loginUser("admin_hust", securityProperties.adminBootstrapPassword());
        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());

        try (SseSubscription sub1 = openSseSubscription(tokenD);
             SseSubscription sub2 = openSseSubscription(tokenD);
             SseSubscription sub3 = openSseSubscription(tokenD);
             SseSubscription sub4 = openSseSubscription(tokenD)) {

            SseFrame supersededFrame = sub1.awaitFrame("superseded", "SUPERSEDED", 5);
            assertThat(supersededFrame.id()).isNotBlank();
            assertThat(supersededFrame.data().get("eventType").asString()).isEqualTo("SUPERSEDED");
            assertThat(supersededFrame.data().get("studentCode").asString()).isEqualTo(STUDENT_D);
            assertThat(supersededFrame.data().get("holdId").isNull()).isTrue();
            assertThat(supersededFrame.data().get("loanId").isNull()).isTrue();
            assertThat(sub1.awaitClosed(3)).isTrue();
            assertThat(eventBroker.activeConnectionCount(STUDENT_D))
                    .isEqualTo(StudentLendingEventBroker.MAX_EMITTERS_PER_USER);

            EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenD)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "studentCode", STUDENT_D, "needExtensionCord", false))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            JsonNode holdJson = jsonMapper.readTree(holdRes.getResponseBody());
            long holdId = holdJson.get("holdId").asLong();
            String qrPayload = holdJson.get("qrPayload").asString();

            sub2.awaitEvent("HOLD_CREATED", 5);
            sub3.awaitEvent("HOLD_CREATED", 5);
            sub4.awaitEvent("HOLD_CREATED", 5);

            // Race 2 concurrent staff checkout requests for the same hold -> 1x 201, 1x 409.
            List<Integer> statuses = runConcurrentCheckoutRace(
                    qrPayload,
                    d9Id,
                    holdId,
                    List.of(staffToken, adminToken)
            );
            assertThat(statuses).containsExactlyInAnyOrder(201, 409);

            JsonNode checkedOutEvt = sub4.awaitEvent("LOAN_CHECKED_OUT", 5);
            assertThat(checkedOutEvt.get("holdId").asLong()).isEqualTo(holdId);
            assertThat(sub4.pollEvent(300)).isNull();
        }
    }

    @Test
    void logoutTerminatesActiveSseStreamAndDeliversZeroSubsequentEvents()
            throws IOException, InterruptedException {
        TestStudentAuthHelper.RegisteredStudentSession session =
                TestStudentAuthHelper.registerVerifyAndLoginStudent(
                        restTestClient,
                        jsonMapper,
                        STUDENT_E,
                        STUDENT_E + "@sis.hust.edu.vn",
                        "Logout SSE Student",
                        "LogoutSse@2026"
                );
        long d9Id = queryCounterId("D9-T1");
        String staffToken = loginUser("staff_d9", securityProperties.staffBootstrapPassword());

        try (SseSubscription sub = openSseSubscription(session.accessToken())) {
            assertThat(eventBroker.activeConnectionCount(STUDENT_E)).isEqualTo(1);

            EntityExchangeResult<byte[]> holdRes = restTestClient.post().uri("/api/v1/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + session.accessToken())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("counterId", d9Id, "studentCode", STUDENT_E, "needExtensionCord", false))
                    .exchange()
                    .expectStatus().isCreated()
                    .expectBody()
                    .returnResult();
            long holdId = jsonMapper.readTree(holdRes.getResponseBody()).get("holdId").asLong();
            sub.awaitEvent("HOLD_CREATED", 5);

            restTestClient.post().uri("/api/v1/auth/logout")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + session.accessToken())
                    .header(HttpHeaders.COOKIE, session.sessionCookiePair() + "; " + session.refreshCookiePair())
                    .exchange()
                    .expectStatus().isNoContent();

            assertThat(sub.awaitClosed(3)).isTrue();
            assertThat(eventBroker.activeConnectionCount(STUDENT_E)).isZero();

            // Subsequent lending mutation for that student emits 0 events to the terminated SSE stream.
            restTestClient.post().uri("/api/v1/staff/holds/" + holdId + "/cancel")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                    .exchange()
                    .expectStatus().isOk()
                    .expectBody()
                    .jsonPath("$.status").isEqualTo("CANCELLED");

            assertThat(sub.pollEvent(350)).isNull();

            // Revoked token cannot reopen SSE stream.
            restTestClient.get().uri("/api/v1/me/lending/events")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + session.accessToken())
                    .exchange()
                    .expectStatus().isUnauthorized();
        }
    }

    private List<Integer> runConcurrentCheckoutRace(
            String qrPayload,
            long counterId,
            long holdId,
            List<String> tokens
    ) throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(tokens.size());
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> futures = new ArrayList<>();
        try (SimpleAsyncTaskExecutor raceExecutor = new SimpleAsyncTaskExecutor("sse-race-");
             HttpClient httpClient = HttpClient.newBuilder()
                     .executor(raceExecutor)
                     .build()) {
            for (String bearer : tokens) {
                futures.add(CompletableFuture.supplyAsync(() -> {
                    ready.countDown();
                    try {
                        if (!go.await(5, TimeUnit.SECONDS)) {
                            throw new IllegalStateException("Race latch timeout");
                        }
                        String body = jsonMapper.writeValueAsString(Map.of(
                                "studentCodeOrQr", qrPayload,
                                "counterId", counterId,
                                "holdId", holdId
                        ));
                        HttpRequest req = HttpRequest.newBuilder()
                                .uri(URI.create("http://localhost:" + port + "/api/v1/staff/loans/checkout"))
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearer)
                                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                                .POST(HttpRequest.BodyPublishers.ofString(body))
                                .build();
                        return httpClient.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
                    } catch (IOException | InterruptedException ex) {
                        throw new IllegalStateException("Concurrent checkout failed", ex);
                    }
                }, raceExecutor));
            }
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            return futures.stream().map(future -> future.join()).toList();
        }
    }

    private long queryCounterId(String counterCode) {
        return Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = ?",
                Long.class,
                counterCode
        ));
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

    private SseSubscription openSseSubscription(String bearerToken) throws IOException, InterruptedException {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/me/lending/events"))
                .header(HttpHeaders.ACCEPT, MediaType.TEXT_EVENT_STREAM_VALUE)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
                .GET()
                .build();
        HttpResponse<InputStream> response = client.send(req, HttpResponse.BodyHandlers.ofInputStream());
        assertThat(response.statusCode()).isEqualTo(200);
        return new SseSubscription(client, response, jsonMapper);
    }

    private static final class SseSubscription implements AutoCloseable {

        private final HttpClient client;
        private final InputStream stream;
        private final java.net.http.HttpHeaders headers;
        private final JsonMapper jsonMapper;
        private final SimpleAsyncTaskExecutor executor;
        private final BlockingQueue<JsonNode> events = new LinkedBlockingQueue<>();
        private final BlockingQueue<SseFrame> frames = new LinkedBlockingQueue<>();
        private final CountDownLatch closedLatch = new CountDownLatch(1);
        private final AtomicBoolean closed = new AtomicBoolean(false);
        private final Future<?> readerTask;

        private SseSubscription(
                HttpClient client,
                HttpResponse<InputStream> response,
                JsonMapper jsonMapper
        ) {
            this.client = client;
            this.stream = response.body();
            this.headers = response.headers();
            this.jsonMapper = jsonMapper;
            this.executor = new SimpleAsyncTaskExecutor("sse-sub-");
            this.executor.setVirtualThreads(true);
            this.readerTask = this.executor.submit(this::readLoop);
        }

        private void readLoop() {
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String currentEvent = null;
                String currentId = null;
                StringBuilder dataBuf = new StringBuilder();
                while (!closed.get()) {
                    String line = reader.readLine();
                    if (line == null) {
                        break;
                    }
                    if (line.isEmpty()) {
                        if (!dataBuf.isEmpty()) {
                            JsonNode parsed = jsonMapper.readTree(dataBuf.toString());
                            frames.add(new SseFrame(currentEvent, currentId, parsed));
                            if ("lending-updated".equals(currentEvent)) {
                                events.add(parsed);
                            }
                        }
                        currentEvent = null;
                        currentId = null;
                        dataBuf.setLength(0);
                    } else if (line.startsWith("id:")) {
                        currentId = line.substring(3).trim();
                    } else if (line.startsWith("event:")) {
                        currentEvent = line.substring(6).trim();
                    } else if (line.startsWith("data:")) {
                        String payload = line.substring(5);
                        dataBuf.append(payload.startsWith(" ") ? payload.substring(1) : payload);
                    }
                }
            } catch (IOException expected) {
                // Stream closed cleanly on unsubscribe or eviction.
            } finally {
                closed.set(true);
                closedLatch.countDown();
            }
        }

        java.net.http.HttpHeaders responseHeaders() {
            return headers;
        }

        JsonNode awaitEvent(String expectedType, long timeoutSeconds) throws InterruptedException {
            long deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(timeoutSeconds);
            while (System.nanoTime() < deadlineNanos) {
                long remainingMs = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime());
                JsonNode node = events.poll(Math.max(1L, remainingMs), TimeUnit.MILLISECONDS);
                if (node != null && expectedType.equals(node.path("eventType").asString())) {
                    return node;
                }
            }
            throw new AssertionError("Timed out waiting for SSE event " + expectedType);
        }

        SseFrame awaitFrame(String expectedEventName, String expectedType, long timeoutSeconds)
                throws InterruptedException {
            long deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(timeoutSeconds);
            while (System.nanoTime() < deadlineNanos) {
                long remainingMs = TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime());
                SseFrame frame = frames.poll(Math.max(1L, remainingMs), TimeUnit.MILLISECONDS);
                if (frame != null
                        && Objects.equals(expectedEventName, frame.eventName())
                        && expectedType.equals(frame.data().path("eventType").asString())) {
                    return frame;
                }
            }
            throw new AssertionError(
                    "Timed out waiting for SSE frame " + expectedEventName + "/" + expectedType
            );
        }

        JsonNode pollEvent(long timeoutMs) throws InterruptedException {
            return events.poll(timeoutMs, TimeUnit.MILLISECONDS);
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

    private record SseFrame(String eventName, String id, JsonNode data) {
    }
}
