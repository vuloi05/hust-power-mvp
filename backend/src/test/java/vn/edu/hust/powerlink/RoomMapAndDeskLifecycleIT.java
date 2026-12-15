package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import java.util.Objects;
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
import vn.edu.hust.powerlink.scheduler.DeskAutoResetSweeper;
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
    "powerlink.scheduler.enabled=false",
    "powerlink.time.fixed-instant=2026-12-03T03:00:00Z"
})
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
    private AppUserRepository appUserRepository;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private DeskAutoResetSweeper deskAutoResetSweeper;

    @Autowired
    private Clock clock;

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
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "202261%");
        jdbcTemplate.update("DELETE FROM staff_users WHERE username = 'it_lifecycle_staff'");
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'AVAILABLE',
                    free_ports = d.total_ports,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL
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
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v)
                        .contains("no-cache")
                        .contains("private")
                        .doesNotContain("max-age=15")
                        .doesNotContain("public")
                        .doesNotContain("no-store"))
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

        String etag = Objects.requireNonNull(
                d9501Result.getResponseHeaders().getETag(),
                "Missing ETag header");
        assertThat(etag).isNotBlank().startsWith("W/\"");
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
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("D3-5-201")
                .jsonPath("$.room.capacitySeats").isEqualTo(192)
                .jsonPath("$.room.viewOnly").isEqualTo(true)
                .jsonPath("$.viewOnly").isEqualTo(true)
                .jsonPath("$.desks.length()").isEqualTo(0)
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D9")
                .jsonPath("$.nearbyAvailableRooms").isNotEmpty()
                .jsonPath("$.nearbyAvailableRooms[0].buildingCode").isEqualTo("D9");

        restTestClient.get().uri("/api/v1/rooms/C7-614M/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("C7-614M")
                .jsonPath("$.room.capacitySeats").doesNotExist()
                .jsonPath("$.viewOnly").isEqualTo(true)
                .jsonPath("$.desks.length()").isEqualTo(0);

        restTestClient.get().uri("/api/v1/rooms/c7-614m/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("C7-614M");

        restTestClient.get().uri("/api/v1/rooms/B1-301a/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("B1-301a")
                .jsonPath("$.room.capacitySeats").isEqualTo(48)
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("TQB");

        restTestClient.get().uri("/api/v1/rooms/B1-HOI-TRUONG/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("B1-HOI-TRUONG")
                .jsonPath("$.room.roomProfile").isEqualTo("AUDITORIUM")
                .jsonPath("$.room.capacitySeats").isEqualTo(350);

        restTestClient.get().uri("/api/v1/rooms/C7-E301/map")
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
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        // Warm rooms, floor-map, room-map, and buildings caches & capture ETags before check-in.
        String buildingsEtagBefore = Objects.requireNonNull(
                restTestClient.get().uri("/api/v1/topology/buildings")
                        .exchange().expectStatus().isOk().expectBody().returnResult()
                        .getResponseHeaders().getETag());
        String roomsEtagBefore = Objects.requireNonNull(
                restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                        .exchange().expectStatus().isOk().expectBody().returnResult()
                        .getResponseHeaders().getETag());
        String roomMapEtagBefore = Objects.requireNonNull(
                restTestClient.get().uri("/api/v1/rooms/D9-306/map")
                        .exchange().expectStatus().isOk().expectBody().returnResult()
                        .getResponseHeaders().getETag());
        String floorMapEtagBefore = Objects.requireNonNull(
                restTestClient.get().uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=3")
                        .exchange().expectStatus().isOk().expectBody().returnResult()
                        .getResponseHeaders().getETag());

        // Check-in for wrong shift CA_1 at pinned 10:00 ICT (CA_2) must fail 409 INVALID_STATE_TRANSITION.
        restTestClient.post()
                .uri("/api/v1/desks/" + a1DeskId + "/check-in")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "portCount", 1, "shiftCode", "CA_1"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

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

        // Post-mutation conditional GETs with stale ETags must return 200 OK with fresh ETags.
        String buildingsEtagAfter = restTestClient.get().uri("/api/v1/topology/buildings")
                .header(HttpHeaders.IF_NONE_MATCH, buildingsEtagBefore)
                .exchange().expectStatus().isOk().expectBody().returnResult().getResponseHeaders().getETag();
        assertThat(buildingsEtagAfter).isNotBlank().isNotEqualTo(buildingsEtagBefore);
        String roomsEtagAfter = restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                .header(HttpHeaders.IF_NONE_MATCH, roomsEtagBefore)
                .exchange().expectStatus().isOk().expectBody().returnResult().getResponseHeaders().getETag();
        assertThat(roomsEtagAfter).isNotBlank().isNotEqualTo(roomsEtagBefore);
        String roomMapEtagAfter = restTestClient.get().uri("/api/v1/rooms/D9-306/map")
                .header(HttpHeaders.IF_NONE_MATCH, roomMapEtagBefore)
                .exchange().expectStatus().isOk().expectBody().returnResult().getResponseHeaders().getETag();
        assertThat(roomMapEtagAfter).isNotBlank().isNotEqualTo(roomMapEtagBefore);
        String floorMapEtagAfter = restTestClient.get().uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=3")
                .header(HttpHeaders.IF_NONE_MATCH, floorMapEtagBefore)
                .exchange().expectStatus().isOk().expectBody().returnResult().getResponseHeaders().getETag();
        assertThat(floorMapEtagAfter).isNotBlank().isNotEqualTo(floorMapEtagBefore);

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

        // Single report keeps desk AVAILABLE; duplicate OPEN report returns 409; 2nd distinct reporter flips.
        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "Loose socket"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "Duplicate"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .header("X-Student-Code", STUDENT_B)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "MAINTENANCE", "note", "Confirmed"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);

        // Permanent MAINTENANCE desk (D9-501 D7) is NEVER flipped by student reports.
        restTestClient.post().uri("/api/v1/desks/" + d9501MaintenanceDeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE", "note", "Seems fixed"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);

        jdbcTemplate.update(
                "DELETE FROM desk_reports WHERE student_code IN (?, ?)",
                STUDENT_A,
                STUDENT_B
        );
        jdbcTemplate.update(
                "UPDATE desks SET status = 'AVAILABLE', free_ports = total_ports, "
                        + "crowd_override_status = NULL, crowd_override_expires_at = NULL WHERE id = ?",
                a1DeskId
        );
        jdbcTemplate.update("UPDATE outlet_ports SET status = 'AVAILABLE' WHERE desk_id = ?", a1DeskId);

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
        Cache buildingsCache = Objects.requireNonNull(
                cacheManager.getCache(CacheNames.BUILDINGS), "Missing buildings cache");
        Cache roomsCache = Objects.requireNonNull(
                cacheManager.getCache(CacheNames.ROOMS), "Missing rooms cache");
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
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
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
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );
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

    @Test
    void singleStudentReportDoesNotFlipDeskStatusOrPorts() {
        Long a1DeskId = findDeskId("D9-306", "A1");
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );

        restTestClient.post().uri("/api/v1/desks/" + a1DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .header("X-Student-Code", STUDENT_A)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "Single report"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);
    }

    @Test
    void openReportSupersedesOnCorrectionClearsCrowdOverrideAndExpiresByTtl() {
        Long a2DeskId = findDeskId("D9-306", "A2");
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        // 1. Two students report IN_USE -> crowd override sets desk IN_USE.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "IN_USE", "note", "Occupied 1"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "IN_USE", "note", "Occupied 2"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE")
                .jsonPath("$.freePorts").isEqualTo(0);

        // 2. Same student corrects status to AVAILABLE -> supersedes old report and clears crowd override immediately.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE", "note", "Actually free"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);

        // 3. Re-trigger IN_USE override, expire student A's report past TTL -> sweeper dismisses and frees desk.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "IN_USE", "note", "Occupied again"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE");

        jdbcTemplate.update(
                "UPDATE desk_reports SET expires_at = ? WHERE desk_id = ? AND student_code = ? AND status = 'OPEN'",
                Timestamp.from(clock.instant().minusSeconds(30L)),
                a2DeskId,
                STUDENT_A
        );
        deskAutoResetSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, a2DeskId
        )).isEqualTo("AVAILABLE");

        // Student A can submit a new report on the same desk after TTL expiry.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "New shift report"))
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void supersedingToAvailableRejectsSameStatusSpamButAllowsReportingInUseAgain() {
        Long a2DeskId = findDeskId("D9-306", "A2");
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "IN_USE", "note", "Crowd 1"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "IN_USE", "note", "Crowd 2"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE");

        // Student A supersedes to AVAILABLE -> crowd override clears immediately.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE", "note", "Seat vacated"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);

        // Same-status re-report in the same window is rejected (409), while status change succeeds.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE", "note", "Duplicate"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "IN_USE", "note", "Occupied later"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE");
    }

    @Test
    void maintenanceOpenReportStaysOpenAcrossTtlExpiryAndStudentSupersede() {
        Long a2DeskId = findDeskId("D9-306", "A2");
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_A
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        // 1. Student A reports MAINTENANCE, then supersedes with AVAILABLE within 60m.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "MAINTENANCE", "note", "Socket sparking"))
                .exchange()
                .expectStatus().isOk();

        Long supersededMaintId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = ? "
                        + "AND reported_status = 'MAINTENANCE' ORDER BY id DESC LIMIT 1",
                Long.class,
                a2DeskId,
                STUDENT_A
        );

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_A, "reportedStatus", "AVAILABLE", "note", "False alarm"))
                .exchange()
                .expectStatus().isOk();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, supersededMaintId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, supersededMaintId
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, supersededMaintId
        )).isNull();

        // 2. Student B reports MAINTENANCE, expires past TTL, and re-reports without sweeper.
        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "MAINTENANCE", "note", "Loose pin"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE");

        Long expiredMaintId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = ? "
                        + "AND reported_status = 'MAINTENANCE' ORDER BY id DESC LIMIT 1",
                Long.class,
                a2DeskId,
                STUDENT_B
        );
        jdbcTemplate.update(
                "UPDATE desk_reports SET created_at = ?, expires_at = ? WHERE id = ?",
                Timestamp.from(clock.instant().minusSeconds(7200L)),
                Timestamp.from(clock.instant().minusSeconds(60L)),
                expiredMaintId
        );

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "MAINTENANCE", "note", "Still sparking"))
                .exchange()
                .expectStatus().isOk();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, expiredMaintId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, expiredMaintId
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, expiredMaintId
        )).isNull();
    }

    @Test
    void nullExpiresAtReportAtExactTtlBoundaryDoesNotCountTowardConsensus() {
        Long a2DeskId = findDeskId("D9-306", "A2");
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, STUDENT_B
        );

        // Seed pre-V10 report with expires_at = NULL created exactly 60 minutes ago (created_at + TTL == now).
        jdbcTemplate.update(
                """
                INSERT INTO desk_reports (
                    desk_id, student_code, reported_status, note, created_at, expires_at, status, consensus_active
                )
                VALUES (?, ?, 'IN_USE', 'Exact TTL boundary null-expiry report', ?, NULL, 'OPEN', TRUE)
                """,
                a2DeskId,
                STUDENT_A,
                Timestamp.from(clock.instant().minusSeconds(3600L))
        );

        restTestClient.post().uri("/api/v1/desks/" + a2DeskId + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", STUDENT_B, "reportedStatus", "IN_USE", "note", "Second reporter"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE")
                .jsonPath("$.freePorts").isEqualTo(2);
    }

    @Test
    void roomMapExposesIsEstimatedProvenanceForOriginalAndExpandedRooms() {
        restTestClient.get().uri("/api/v1/rooms/D9-302/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("D9-302")
                .jsonPath("$.room.isEstimated").isEqualTo(false);

        restTestClient.get().uri("/api/v1/rooms/TC-504/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.code").isEqualTo("TC-504")
                .jsonPath("$.room.isEstimated").isEqualTo(true)
                .jsonPath("$.desks.length()").isEqualTo(18);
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
