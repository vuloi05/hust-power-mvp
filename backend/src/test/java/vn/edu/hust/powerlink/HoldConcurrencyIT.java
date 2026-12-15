package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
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
class HoldConcurrencyIT {

    private static final String SINGLE_STUDENT = "20269999";

    @LocalServerPort
    private int port;

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private AppUserRepository appUserRepository;

    @AfterEach
    void restoreLendingSeedBaseline() {
        jdbcTemplate.update("DELETE FROM power_loans WHERE student_code LIKE '2026%'");
        jdbcTemplate.update("DELETE FROM power_holds WHERE student_code LIKE '2026%'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "2026%");
        jdbcTemplate.update("DELETE FROM staff_users WHERE username = 'it_hold_conc_staff'");

        // Restore original counter capacities and battery units for D9-T1, TC-T1, D4-T1, TQB-T3.
        restoreCounter("D9-T1", 6, 5);
        restoreCounter("TC-T1", 5, 4);
        restoreCounter("D4-T1", 4, 4);
        restoreCounter("TQB-T3", 7, 5);

        Cache cache = cacheManager.getCache(CacheNames.COUNTERS);
        if (cache != null) {
            cache.clear();
        }
    }

    @Test
    void fiftyConcurrentStudentsCompetingForLastBatteryYieldOneCreatedAndFortyNineOutOfStock()
            throws IOException, InterruptedException {
        Long d9CounterId = findCounterId("D9-T1");
        reduceCounterToSingleAvailableBattery(d9CounterId, "D9-T1");

        int requestCount = 50;
        List<HttpRequest> requests = new ArrayList<>(requestCount);
        for (int i = 0; i < requestCount; i++) {
            String studentCode = String.format("2026%04d", i + 1);
            requests.add(buildCreateHoldRequest(d9CounterId, studentCode));
        }

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long outOfStockCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value()
                        && "OUT_OF_STOCK".equals(r.code())
                        && r.alternativesCount() >= 1)
                .count();

        assertThat(createdCount).isEqualTo(1L);
        assertThat(outOfStockCount).isEqualTo(49L);

        Integer availBatteries = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?",
                Integer.class,
                d9CounterId
        );
        Integer heldCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM power_holds WHERE counter_id = ? AND status = 'HELD'",
                Integer.class,
                d9CounterId
        );
        assertThat(availBatteries).isZero();
        assertThat(heldCount).isEqualTo(1);
    }

    @Test
    void twentyConcurrentHoldRequestsForSingleStudentYieldOneCreatedAndCleanStockRollback()
            throws IOException, InterruptedException {
        int totalAvailBefore = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT SUM(available_batteries) FROM lending_counters",
                Integer.class
        ), "Missing total available batteries before test");

        List<Long> stockedCounterIds = jdbcTemplate.queryForList(
                "SELECT id FROM lending_counters WHERE available_batteries > 0 ORDER BY id ASC",
                Long.class
        );
        assertThat(stockedCounterIds).hasSize(4);

        List<HttpRequest> requests = new ArrayList<>(20);
        for (int i = 0; i < 20; i++) {
            long counterId = stockedCounterIds.get(i % stockedCounterIds.size());
            requests.add(buildCreateHoldRequest(counterId, SINGLE_STUDENT));
        }

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long activeLimitCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value()
                        && "ACTIVE_LIMIT_REACHED".equals(r.code()))
                .count();

        assertThat(createdCount).isEqualTo(1L);
        assertThat(activeLimitCount).isEqualTo(19L);

        Integer totalAvailAfter = jdbcTemplate.queryForObject(
                "SELECT SUM(available_batteries) FROM lending_counters",
                Integer.class
        );
        Integer studentActiveHolds = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM power_holds WHERE student_code = ? AND status = 'HELD'",
                Integer.class,
                SINGLE_STUDENT
        );
        assertThat(totalAvailAfter).isEqualTo(totalAvailBefore - 1);
        assertThat(studentActiveHolds).isEqualTo(1);
    }

    @Test
    void tenConcurrentStaffCheckoutsForSingleRemainingBatteryYieldOneCreatedAndNineOutOfStock()
            throws IOException, InterruptedException {
        Long d9CounterId = findCounterId("D9-T1");
        reduceCounterToSingleAvailableBattery(d9CounterId, "D9-T1");
        String staffToken = issueStaffToken();

        List<HttpRequest> requests = new ArrayList<>(10);
        for (int i = 0; i < 10; i++) {
            String studentCode = String.format("20265%03d", i + 1);
            requests.add(buildStaffCheckoutRequest(d9CounterId, studentCode, staffToken));
        }

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long outOfStockCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value()
                        && "OUT_OF_STOCK".equals(r.code()))
                .count();

        assertThat(createdCount).isEqualTo(1L);
        assertThat(outOfStockCount).isEqualTo(9L);

        Integer availCounter = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?",
                Integer.class,
                d9CounterId
        );
        Integer availUnits = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM battery_units WHERE counter_id = ? AND status = 'AVAILABLE'",
                Integer.class,
                d9CounterId
        );
        assertThat(availCounter).isZero();
        assertThat(availUnits).isZero();
    }

    @Test
    void concurrentCreateHoldAndWalkInStaffCheckoutForSameStudentYieldExactlyOneActiveArtifact()
            throws IOException, InterruptedException {
        Long d9CounterId = findCounterId("D9-T1");
        int availBefore = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?",
                Integer.class,
                d9CounterId
        ), "Missing available_batteries before test");
        String staffToken = issueStaffToken();
        List<HttpRequest> requests = List.of(
                buildCreateHoldRequest(d9CounterId, SINGLE_STUDENT),
                buildStaffCheckoutRequest(d9CounterId, SINGLE_STUDENT, staffToken)
        );

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long conflictCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value()
                        && "ACTIVE_LIMIT_REACHED".equals(r.code()))
                .count();
        // Either staffCheckout wins first (1 created, 1 conflict) or createHold commits first and
        // staffCheckout converts that HELD hold into an ACTIVE loan (2 created, 0 conflict).
        assertThat(results).hasSize(2);
        assertThat(createdCount + conflictCount).isEqualTo(2L);
        boolean checkoutFirst = createdCount == 1L && conflictCount == 1L;
        boolean holdThenConvert = createdCount == 2L && conflictCount == 0L;
        assertThat(checkoutFirst || holdThenConvert)
                .as("Expected (1 created, 1 conflict) or (2 created via hold->convert) but got %s", results)
                .isTrue();

        int heldCount = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM power_holds WHERE student_code = ? AND status = 'HELD'",
                Integer.class,
                SINGLE_STUDENT
        ), "Missing heldCount");
        int activeLoans = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM power_loans WHERE student_code = ? AND status IN ('ACTIVE', 'OVERDUE')",
                Integer.class,
                SINGLE_STUDENT
        ), "Missing activeLoans");
        Integer availAfter = jdbcTemplate.queryForObject(
                "SELECT available_batteries FROM lending_counters WHERE id = ?",
                Integer.class,
                d9CounterId
        );
        assertThat(heldCount + activeLoans).isEqualTo(1);
        assertThat(availAfter).isEqualTo(availBefore - 1);
    }

    private void reduceCounterToSingleAvailableBattery(long counterId, String counterCode) {
        jdbcTemplate.update(
                "UPDATE lending_counters SET available_batteries = 1 WHERE id = ?",
                counterId
        );
        jdbcTemplate.update(
                """
                UPDATE battery_units
                SET status = CASE
                    WHEN serial_code = ? THEN 'AVAILABLE'
                    ELSE 'CHARGING'
                END,
                charge_percent = CASE
                    WHEN serial_code = ? THEN 100
                    ELSE 65
                END
                WHERE counter_id = ?
                """,
                "PL-" + counterCode + "-01",
                "PL-" + counterCode + "-01",
                counterId
        );
    }

    private void restoreCounter(String code, int availableBatteries, int availableCords) {
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET available_batteries = ?,
                    available_extension_cords = ?
                WHERE code = ?
                """,
                availableBatteries,
                availableCords,
                code
        );
        jdbcTemplate.update(
                """
                UPDATE battery_units bu
                SET status = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= ? THEN 'AVAILABLE'
                        WHEN bu.serial_code IN ('PL-TC-T1-07', 'PL-D4-T1-07') THEN 'LOANED'
                        ELSE 'CHARGING'
                    END,
                    charge_percent = CASE
                        WHEN RIGHT(bu.serial_code, 2)::INTEGER <= ? THEN 100
                        WHEN bu.serial_code IN ('PL-TC-T1-07', 'PL-D4-T1-07') THEN 64
                        ELSE 65
                    END
                FROM lending_counters lc
                WHERE bu.counter_id = lc.id
                  AND lc.code = ?
                """,
                availableBatteries,
                availableBatteries,
                code
        );
    }

    private Long findCounterId(String code) {
        Long id = jdbcTemplate.queryForObject(
                "SELECT id FROM lending_counters WHERE code = ?",
                Long.class,
                code
        );
        assertThat(id).isNotNull();
        return id;
    }

    private HttpRequest buildCreateHoldRequest(long counterId, String studentCode) {
        String body = jsonMapper.writeValueAsString(Map.of(
                "counterId", counterId,
                "studentCode", studentCode,
                "needExtensionCord", false,
                "laptopBatteryPercent", 15
        ));
        String token = TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentCode);
        return HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/holds"))
                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header("X-Student-Code", studentCode)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
    }

    private HttpRequest buildStaffCheckoutRequest(long counterId, String studentCode, String staffToken) {
        TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentCode);
        String body = jsonMapper.writeValueAsString(Map.of(
                "studentCodeOrQr", studentCode,
                "counterId", counterId,
                "needExtensionCord", false
        ));
        return HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/staff/loans/checkout"))
                .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
    }

    private List<AttemptResult> executeConcurrentRequests(List<HttpRequest> requests)
            throws IOException, InterruptedException {
        try (HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .build()) {
            httpClient.send(
                    HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/health")).GET().build(),
                    HttpResponse.BodyHandlers.discarding()
            );

            CountDownLatch readyGate = new CountDownLatch(requests.size());
            CountDownLatch startGate = new CountDownLatch(1);
            try (SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("hold-conc-")) {
                executor.setVirtualThreads(true);
                List<CompletableFuture<HttpResponse<String>>> futures = requests.stream()
                        .map(req -> CompletableFuture.supplyAsync(() -> {
                            readyGate.countDown();
                            try {
                                if (!startGate.await(5L, TimeUnit.SECONDS)) {
                                    throw new IllegalStateException("Timed out waiting for startGate");
                                }
                                return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                            } catch (IOException | InterruptedException ex) {
                                throw new IllegalStateException("Concurrent lending request failed", ex);
                            }
                        }, executor))
                        .toList();

                assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
                startGate.countDown();
                CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();

                List<AttemptResult> results = new ArrayList<>(futures.size());
                for (CompletableFuture<HttpResponse<String>> future : futures) {
                    HttpResponse<String> response = future.join();
                    if (response.statusCode() == HttpStatus.CREATED.value()) {
                        results.add(new AttemptResult(response.statusCode(), "CREATED", 0));
                    } else {
                        JsonNode problem = jsonMapper.readTree(response.body());
                        String code = problem.hasNonNull("code") ? problem.get("code").asString() : "";
                        int alts = problem.has("suggestedAlternatives")
                                ? problem.get("suggestedAlternatives").size()
                                : 0;
                        results.add(new AttemptResult(response.statusCode(), code, alts));
                    }
                }
                return results;
            }
        }
    }

    private String issueStaffToken() {
        String username = "it_hold_conc_staff";
        String rawPw = "pw-" + UUID.randomUUID();
        StaffUserEntity staff = staffUserRepository.findByUsername(username)
                .orElseGet(() -> new StaffUserEntity(username, passwordEncoder.encode(rawPw), "ROLE_STAFF", 1L, true));
        staff.setPasswordHash(passwordEncoder.encode(rawPw));
        staffUserRepository.save(staff);

        byte[] res = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", rawPw))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(res).get("token").asString();
    }

    private record AttemptResult(int status, String code, int alternativesCount) {
    }
}
