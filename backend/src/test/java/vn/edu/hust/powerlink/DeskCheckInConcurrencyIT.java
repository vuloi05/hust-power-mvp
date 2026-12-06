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
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false",
    "powerlink.time.fixed-instant=2026-12-03T03:00:00Z"
})
class DeskCheckInConcurrencyIT {

    private static final String SINGLE_STUDENT = "20259999";

    @LocalServerPort
    private int port;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private AppUserRepository appUserRepository;

    @AfterEach
    void cleanupConcurrencyState() {
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code LIKE '2025%'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "2025%");
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'AVAILABLE',
                    free_ports = d.total_ports
                FROM rooms r
                WHERE d.room_id = r.id
                  AND r.code IN ('D9-306', 'D9-401', 'TQB-301', 'TQB-303', 'TQB-402')
                  AND d.has_outlet = TRUE
                """);
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = 'AVAILABLE'
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code IN ('D9-306', 'D9-401', 'TQB-301', 'TQB-303', 'TQB-402')
                """);
        evictCache(CacheNames.BUILDINGS);
        evictCache(CacheNames.ROOMS);
    }

    @Test
    void fiftyConcurrentStudentsCompetingForLastPortYieldOneCreatedAndFortyNineConflicts()
            throws IOException, InterruptedException {
        long deskId = Objects.requireNonNull(jdbcTemplate.queryForObject(
                """
                SELECT d.id
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code = 'D9-306' AND d.desk_code = 'A1'
                """,
                Long.class
        ), "Missing D9-306 A1 desk id");

        // Reduce D9-306 A1 to 1 free port so 50 concurrent requests race for the final available port.
        jdbcTemplate.update("UPDATE desks SET free_ports = 1, status = 'AVAILABLE' WHERE id = ?", deskId);
        jdbcTemplate.update(
                "UPDATE outlet_ports SET status = 'IN_USE' WHERE desk_id = ? AND port_index = 2",
                deskId
        );

        int requestCount = 50;
        List<HttpRequest> requests = new ArrayList<>(requestCount);
        for (int i = 0; i < requestCount; i++) {
            String studentCode = String.format("2025%04d", i + 1);
            requests.add(buildCheckInRequest(deskId, studentCode));
        }

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long noFreePortsCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value() && "NO_FREE_PORTS".equals(r.code()))
                .count();

        assertThat(createdCount).isEqualTo(1L);
        assertThat(noFreePortsCount).isEqualTo(49L);

        Integer freePorts = jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, deskId);
        Integer availPorts = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM outlet_ports WHERE desk_id = ? AND status = 'AVAILABLE'",
                Integer.class,
                deskId
        );
        Integer activeSessions = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_sessions WHERE desk_id = ? AND status = 'ACTIVE'",
                Integer.class,
                deskId
        );
        assertThat(freePorts).isZero();
        assertThat(availPorts).isZero();
        assertThat(activeSessions).isEqualTo(1);
    }

    @Test
    void twentyConcurrentRequestsBySameStudentYieldOneCreatedAndRollbackLoserPorts()
            throws IOException, InterruptedException {
        List<Long> candidateDesks = jdbcTemplate.queryForList("""
                SELECT d.id
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE r.code IN ('D9-401', 'TQB-301', 'TQB-303', 'TQB-402')
                  AND d.has_outlet = TRUE
                  AND d.status = 'AVAILABLE'
                  AND d.free_ports >= 1
                ORDER BY d.id ASC
                LIMIT 20
                """, Long.class);
        assertThat(candidateDesks).hasSize(20);

        List<HttpRequest> requests = candidateDesks.stream()
                .map(deskId -> buildCheckInRequest(deskId, SINGLE_STUDENT))
                .toList();

        List<AttemptResult> results = executeConcurrentRequests(requests);

        long createdCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CREATED.value())
                .count();
        long limitCount = results.stream()
                .filter(r -> r.status() == HttpStatus.CONFLICT.value()
                        && "ACTIVE_LIMIT_REACHED".equals(r.code()))
                .count();

        assertThat(createdCount).isEqualTo(1L);
        assertThat(limitCount).isEqualTo(19L);

        Integer activeForStudent = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_sessions WHERE student_code = ? AND status = 'ACTIVE'",
                Integer.class,
                SINGLE_STUDENT
        );
        Integer portMismatches = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM desks d
                LEFT JOIN (
                    SELECT desk_id,
                           COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS free_cnt
                    FROM outlet_ports
                    GROUP BY desk_id
                ) p ON p.desk_id = d.id
                WHERE d.free_ports <> COALESCE(p.free_cnt, 0)
                """, Integer.class);

        assertThat(activeForStudent).isEqualTo(1);
        assertThat(portMismatches).isZero();
    }

    private HttpRequest buildCheckInRequest(long deskId, String studentCode) {
        String jsonBody = jsonMapper.writeValueAsString(Map.of("studentCode", studentCode, "portCount", 1));
        String token = TestStudentAuthHelper.ensureStudentAndIssueToken(appUserRepository, tokenService, studentCode);
        return HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/desks/" + deskId + "/check-in"))
                .header("Content-Type", "application/json")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header("X-Student-Code", studentCode)
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();
    }

    private List<AttemptResult> executeConcurrentRequests(List<HttpRequest> requests)
            throws IOException, InterruptedException {
        try (HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .build()) {
            // Warm up DispatcherServlet and Hikari pool before firing the concurrent burst.
            httpClient.send(
                    HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/health")).GET().build(),
                    HttpResponse.BodyHandlers.discarding()
            );

            CountDownLatch readyGate = new CountDownLatch(requests.size());
            CountDownLatch startGate = new CountDownLatch(1);
            try (SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("desk-conc-")) {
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
                                throw new IllegalStateException("Concurrent desk check-in request failed", ex);
                            }
                        }, executor))
                        .toList();

                assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
                startGate.countDown();
                CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();

                List<AttemptResult> results = new ArrayList<>(futures.size());
                for (CompletableFuture<HttpResponse<String>> future : futures) {
                    results.add(toAttemptResult(future.join()));
                }
                return results;
            }
        }
    }

    private AttemptResult toAttemptResult(HttpResponse<String> response) {
        if (response.statusCode() == HttpStatus.CREATED.value()) {
            return new AttemptResult(response.statusCode(), "CREATED");
        }
        JsonNode problem = jsonMapper.readTree(response.body());
        String code = problem.hasNonNull("code") ? problem.get("code").asString() : "";
        return new AttemptResult(response.statusCode(), code);
    }

    private void evictCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }

    private record AttemptResult(int status, String code) {
    }
}
