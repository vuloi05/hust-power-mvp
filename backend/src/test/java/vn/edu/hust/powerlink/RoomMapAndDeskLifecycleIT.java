package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class RoomMapAndDeskLifecycleIT {

    private static final String STUDENT_A = "20226101";
    private static final String STUDENT_B = "20226102";

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private TokenService tokenService;

    @AfterEach
    void restoreTestDesksAndCleanTestSessions() {
        jdbcTemplate.update(
                "DELETE FROM desk_reports WHERE student_code IN (?, ?)",
                STUDENT_A,
                STUDENT_B
        );
        jdbcTemplate.update(
                "DELETE FROM desk_sessions WHERE student_code IN (?, ?)",
                STUDENT_A,
                STUDENT_B
        );
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'AVAILABLE',
                    free_ports = d.total_ports
                FROM rooms r
                WHERE d.room_id = r.id
                  AND r.code = 'D9-306'
                  AND d.has_outlet = TRUE
                """);
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = 'AVAILABLE'
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code = 'D9-306'
                """);
        evictAllCaches();
    }

    @Test
    void roomMapNormalizesCodeMasksActiveHolderOrdersNearbyRoomsAndSupportsEtag304() {
        EntityExchangeResult<byte[]> d9501Result = restTestClient.get().uri("/api/v1/rooms/D9-501/map")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("D9-501")
                .jsonPath("$.room.roomProfile").isEqualTo("LECTURE_TIERED")
                .jsonPath("$.desks.length()").isEqualTo(28)
                .returnResult();

        JsonNode d9501 = jsonMapper.readTree(d9501Result.getResponseBody());
        JsonNode a2 = findDeskNode(d9501.get("desks"), "A2");
        JsonNode d7 = findDeskNode(d9501.get("desks"), "D7");
        assertThat(a2.get("status").asString()).isEqualTo("IN_USE");
        assertThat(a2.get("activeHolderMasked").asString()).isEqualTo("2021****");
        assertThat(d7.get("status").asString()).isEqualTo("MAINTENANCE");
        assertThat(d7.get("freePorts").asInt()).isZero();

        String etag = d9501Result.getResponseHeaders().getETag();
        restTestClient.get().uri("/api/v1/rooms/D9-501/map")
                .header(HttpHeaders.IF_NONE_MATCH, etag)
                .exchange()
                .expectStatus().isNotModified();

        restTestClient.get().uri("/api/v1/rooms/TQB-P301/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("TQB-301");

        restTestClient.get().uri("/api/v1/rooms/TQB-401/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.nearbyAvailableRooms[0].code").isEqualTo("TQB-402");

        restTestClient.get().uri("/api/v1/rooms/D3,5-201/map")
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        restTestClient.get().uri("/api/v1/rooms/NONEXISTENT-999/map")
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");
    }

    @Test
    void fullDeskLifecycleEvictsCachesMaintainsDbInvariantsAndEnforcesIdorAndConflicts() {
        long initialD9Ports = getBuildingAvailablePorts("D9");
        Long a1DeskId = findDeskId("D9-306", "A1");
        Long b1NoOutletDeskId = findDeskId("D9-306", "B1");
        Long d9501MaintenanceDeskId = findDeskId("D9-501", "D7");
        String studentTokenA = tokenService.issueStudentToken(STUDENT_A).token();
        String studentTokenB = tokenService.issueStudentToken(STUDENT_B).token();

        // Warm rooms cache before check-in.
        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                .exchange()
                .expectStatus().isOk();

        // Check in 1 port on D9-306 A1 (2 ports total -> 1 free remaining).
        EntityExchangeResult<byte[]> checkInRes = restTestClient.post()
                .uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.deskId").isEqualTo(a1DeskId)
                .jsonPath("$.deskCode").isEqualTo("A1")
                .jsonPath("$.roomCode").isEqualTo("D9-306")
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .returnResult();

        long sessionId = jsonMapper.readTree(checkInRes.getResponseBody()).get("sessionId").asLong();
        assertThat(getBuildingAvailablePorts("D9")).isEqualTo(initialD9Ports - 1);

        // Active desk returns 200 for owner and 403 for different student or staff token.
        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.sessionId").isEqualTo(sessionId)
                .jsonPath("$.status").isEqualTo("ACTIVE");

        restTestClient.get().uri("/api/v1/student/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.sessionId").isEqualTo(sessionId);

        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        String staffToken = issueTestStaffToken();
        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        // Another student cannot leave STUDENT_A's session.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "sessionId", sessionId))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("FORBIDDEN_STUDENT_SCOPE");

        // Second check-in by STUDENT_A fails with ACTIVE_LIMIT_REACHED.
        Long a2DeskId = findDeskId("D9-306", "A2");
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("ACTIVE_LIMIT_REACHED");

        // STUDENT_A leaves A1 -> ports restored and active-desk becomes 204.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "sessionId", sessionId))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("LEFT")
                .jsonPath("$.endedAt").isNotEmpty();

        assertThat(getBuildingAvailablePorts("D9")).isEqualTo(initialD9Ports);

        restTestClient.get().uri("/api/v1/students/" + STUDENT_A + "/active-desk")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .exchange()
                .expectStatus().isNoContent();

        // Double leave yields 409 INVALID_STATE_TRANSITION.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "sessionId", sessionId))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // Report MAINTENANCE then restore AVAILABLE.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "Loose socket"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);

        // Validation and conflict boundary checks.
        restTestClient.post().uri("/api/v1/desks/" + b1NoOutletDeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("NO_FREE_PORTS");

        restTestClient.post().uri("/api/v1/desks/" + d9501MaintenanceDeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("NO_FREE_PORTS");

        restTestClient.post().uri("/api/v1/desks/" + b1NoOutletDeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("NO_OUTLET")
                .jsonPath("$.freePorts").isEqualTo(0)
                .jsonPath("$.hasOutlet").isEqualTo(false)
                .jsonPath("$.extensionCordRecommended").isEqualTo(true)
                .jsonPath("$.lastVerifiedAt").isNotEmpty();

        // GAP-05: failed/rolled-back check-in must NOT evict warmed buildings/rooms caches prematurely.
        restTestClient.get().uri("/api/v1/topology/buildings").exchange().expectStatus().isOk();
        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9").exchange().expectStatus().isOk();
        Cache buildingsCache = cacheManager.getCache(CacheNames.BUILDINGS);
        Cache roomsCache = cacheManager.getCache(CacheNames.ROOMS);
        assertThat(buildingsCache).isNotNull();
        assertThat(roomsCache).isNotNull();
        assertThat(buildingsCache.get("all")).isNotNull();

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 5))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("NO_FREE_PORTS");
        assertThat(buildingsCache.get("all")).isNotNull();

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 0))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/desks/999999/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1))
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        Integer mismatches = jdbcTemplate.queryForObject("""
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
        assertThat(mismatches).isZero();
    }

    @Test
    void rejectsNullBytesOnRoomSearchAndDeskReportWithValidationError() {
        String studentTokenA = tokenService.issueStudentToken(STUDENT_A).token();
        Long a1DeskId = findDeskId("D9-306", "A1");

        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/rooms").queryParam("query", "D9\u0000").build())
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", STUDENT_A,
                        "reportedStatus", "MAINTENANCE",
                        "note", "Loose\u0000socket"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void supportsMultiPortCheckInExplicitShiftMapAndProtectsActiveDeskFromOtherStudentsReport() {
        String studentTokenA = tokenService.issueStudentToken(STUDENT_A).token();
        String studentTokenB = tokenService.issueStudentToken(STUDENT_B).token();
        Long a1DeskId = findDeskId("D9-306", "A1");

        // Explicit shiftCode query param on room map returns requested shift.
        restTestClient.get().uri("/api/v1/rooms/D9-501/map?shiftCode=CA_2")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("D9-501")
                .jsonPath("$.resolvedShiftCode").isEqualTo("CA_2");

        // Check in with portCount = 2 -> desk freePorts drops to 0.
        EntityExchangeResult<byte[]> checkInRes = restTestClient.post()
                .uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 2))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.status").isEqualTo("ACTIVE")
                .returnResult();
        long sessionId = jsonMapper.readTree(checkInRes.getResponseBody()).get("sessionId").asLong();

        Integer freePortsAfterCheckIn = jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, a1DeskId
        );
        assertThat(freePortsAfterCheckIn).isZero();

        // Another student cannot hijack/auto-reset an active desk session by reporting AVAILABLE/MAINTENANCE.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "AVAILABLE"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_sessions WHERE id = ?", String.class, sessionId
        )).isEqualTo("ACTIVE");

        // Owner leaves cleanly -> both ports restored.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "sessionId", sessionId))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("LEFT");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, a1DeskId
        )).isEqualTo(2);
    }

    private long getBuildingAvailablePorts(String buildingCode) {
        byte[] body = restTestClient.get().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode root = jsonMapper.readTree(body);
        for (JsonNode item : root) {
            if (buildingCode.equals(item.get("code").asString())) {
                return item.get("availablePortsCount").asLong();
            }
        }
        throw new AssertionError("Missing building " + buildingCode);
    }

    private Long findDeskId(String roomCode, String deskCode) {
        return jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id WHERE r.code = ? AND d.desk_code = ?",
                Long.class,
                roomCode,
                deskCode
        );
    }

    private JsonNode findDeskNode(JsonNode desks, String deskCode) {
        for (JsonNode desk : desks) {
            if (deskCode.equals(desk.get("deskCode").asString())) {
                return desk;
            }
        }
        throw new AssertionError("Missing desk " + deskCode);
    }

    private String issueTestStaffToken() {
        String username = "it_lifecycle_staff";
        String rawPw = "pw-" + UUID.randomUUID();
        StaffUserEntity staff = staffUserRepository.findByUsername(username)
                .orElseGet(() -> new StaffUserEntity(username, passwordEncoder.encode(rawPw), "ROLE_STAFF", 1L, true));
        staff.setPasswordHash(passwordEncoder.encode(rawPw));
        staffUserRepository.save(staff);

        byte[] loginRes = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", rawPw))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(loginRes).get("token").asString();
    }

    private void evictAllCaches() {
        clearCache(CacheNames.BUILDINGS);
        clearCache(CacheNames.ROOMS);
    }

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }
}
