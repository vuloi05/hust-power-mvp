package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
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
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.admin.AdminService;
import vn.edu.hust.powerlink.admin.AdminUserPatchRequest;
import vn.edu.hust.powerlink.admin.AdminUserView;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.scheduler.DeskAutoResetSweeper;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class AdminApiIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private CacheManager cacheManager;

    @Autowired
    private AdminService adminService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private DeskAutoResetSweeper deskAutoResetSweeper;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private Clock clock;

    @AfterEach
    void restoreAdminTestState() {
        jdbcTemplate.update(
                "UPDATE app_users SET enabled = TRUE, role = 'ROLE_ADMIN' WHERE username = 'admin_hust'"
        );
        jdbcTemplate.update("UPDATE lending_settings SET allow_walk_in_unregistered_checkout = FALSE WHERE id = 1");
        jdbcTemplate.update("UPDATE buildings SET powerlink_enabled = FALSE WHERE code = 'C7'");
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username IN ("
                        + "'staff_tc_test', 'admin_demote_test', 'staff_reassign_test',"
                        + " 'staff_unassigned_test', 'admin_race_2', 'staff_concurrent_patch')"
        );
        jdbcTemplate.update("DELETE FROM desk_reports WHERE student_code LIKE '202611%' OR student_code = '20225551'");
        jdbcTemplate.update("DELETE FROM desk_sessions WHERE student_code LIKE '202611%' OR student_code = '20225551'");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "202611%");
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
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'MAINTENANCE',
                    free_ports = 0,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL
                FROM rooms r
                WHERE d.room_id = r.id
                  AND r.code = 'D9-501'
                  AND d.desk_code = 'D7'
                """);
        jdbcTemplate.update("""
                UPDATE outlet_ports op
                SET status = 'MAINTENANCE'
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE op.desk_id = d.id
                  AND r.code = 'D9-501'
                  AND d.desk_code = 'D7'
                """);
        jdbcTemplate.update("""
                UPDATE desk_reports dr
                SET status = 'OPEN',
                    consensus_active = TRUE,
                    resolved_at = NULL,
                    resolved_by = NULL,
                    resolution_note = NULL
                FROM desks d
                JOIN rooms r ON r.id = d.room_id
                WHERE dr.desk_id = d.id
                  AND r.code = 'D9-501'
                  AND d.desk_code = 'D7'
                  AND dr.student_code = '20235768'
                """);
        clearCache(CacheNames.BUILDINGS);
        clearCache(CacheNames.ROOMS);
    }

    @Test
    void adminOverviewBuildingsCacheEvictionUsersAndReportTriage() {
        String adminToken = loginAsAdmin();

        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.totalBuildings").isEqualTo(14)
                .jsonPath("$.enabledBuildings").isEqualTo(4)
                .jsonPath("$.counters.length()").isEqualTo(5)
                .jsonPath("$.openReportsCount").value(
                        v -> assertThat(((Number) v).longValue()).isGreaterThanOrEqualTo(2L));

        // Warm BUILDINGS and ROOMS caches before toggling C7.
        restTestClient.get().uri("/api/v1/topology/buildings").exchange().expectStatus().isOk();
        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9").exchange().expectStatus().isOk();
        Cache buildingsCache = Objects.requireNonNull(
                cacheManager.getCache(CacheNames.BUILDINGS), "Missing buildings cache");
        Cache roomsCache = Objects.requireNonNull(
                cacheManager.getCache(CacheNames.ROOMS), "Missing rooms cache");
        assertThat(buildingsCache).isNotNull();
        assertThat(roomsCache).isNotNull();
        assertThat(buildingsCache.get("all")).isNotNull();

        restTestClient.patch().uri("/api/v1/admin/buildings/C7")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("powerLinkEnabled", true))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.code").isEqualTo("C7")
                .jsonPath("$.powerLinkEnabled").isEqualTo(true);

        // Caches must be evicted immediately after commit so topology/buildings shows C7 enabled.
        byte[] buildingsAfterPatch = restTestClient.get().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode c7Node = findBuilding(jsonMapper.readTree(buildingsAfterPatch), "C7");
        assertThat(c7Node.get("powerLinkEnabled").asBoolean()).isTrue();

        restTestClient.patch().uri("/api/v1/admin/buildings/C7")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("powerLinkEnabled", false))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.powerLinkEnabled").isEqualTo(false);

        // User management: no passwordHash leaked, create staff, duplicate -> 409, disable -> 401, self-disable -> 409
        byte[] usersBody = restTestClient.get().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        assertThat(usersBody).isNotNull();
        String usersRaw = new String(usersBody, StandardCharsets.UTF_8);
        assertThat(usersRaw).doesNotContain("passwordHash");

        byte[] createdUserBody = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_tc_test",
                        "password", "StaffTest@2026",
                        "role", "STAFF",
                        "displayName", "Staff TC Test",
                        "counterCode", "TC-T1"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.username").isEqualTo("staff_tc_test")
                .jsonPath("$.role").isEqualTo("STAFF")
                .jsonPath("$.counterCode").isEqualTo("TC-T1")
                .jsonPath("$.enabled").isEqualTo(true)
                .returnResult()
                .getResponseBody();
        long createdUserId = jsonMapper.readTree(createdUserBody).get("id").asLong();

        // Duplicate username -> 409 DUPLICATE_USER
        restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_tc_test",
                        "password", "StaffTest@2026",
                        "role", "STAFF",
                        "displayName", "Duplicate Staff"
                ))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("DUPLICATE_USER");

        // Newly created staff account logs in cleanly
        byte[] staffLoginBody = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff_tc_test", "password", "StaffTest@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        String newStaffToken = jsonMapper.readTree(staffLoginBody).get("token").asString();

        // Disable created user -> active token AND login immediately rejected with 401
        restTestClient.patch().uri("/api/v1/admin/users/" + createdUserId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("enabled", false))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.enabled").isEqualTo(false);

        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + newStaffToken)
                .exchange()
                .expectStatus().isUnauthorized();

        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", "staff_tc_test", "password", "StaffTest@2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_CREDENTIALS");

        // Admin cannot disable self
        Long adminUserId = findUserId(jsonMapper.readTree(usersBody).get("users"), "admin_hust");
        restTestClient.patch().uri("/api/v1/admin/users/" + adminUserId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("enabled", false))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // Report triage: resolve D9-501 D7 report and set desk AVAILABLE
        byte[] reportsBody = restTestClient.get().uri("/api/v1/admin/reports?status=OPEN")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode d7Report = findReportByDesk(jsonMapper.readTree(reportsBody).get("reports"), "D9-501", "D7");
        long d7ReportId = d7Report.get("id").asLong();

        // Warm caches before triage
        restTestClient.get().uri("/api/v1/topology/buildings").exchange().expectStatus().isOk();
        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9").exchange().expectStatus().isOk();

        restTestClient.patch().uri("/api/v1/admin/reports/" + d7ReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "Socket replaced by facilities"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RESOLVED")
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE")
                .jsonPath("$.resolvedBy").isEqualTo("admin_hust");

        // Verify NO_OUTLET desk preserves chk_desks_outlet_ports when triaged with SET_AVAILABLE
        Long noOutletDeskId = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'B1'",
                Long.class
        );
        jdbcTemplate.update(
                "INSERT INTO desk_reports (desk_id, student_code, reported_status, note, created_at, status) "
                        + "VALUES (?, '20225551', 'AVAILABLE', 'Center desk check', NOW(), 'OPEN')",
                noOutletDeskId
        );
        Long noOutletReportId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE student_code = '20225551' ORDER BY id DESC LIMIT 1",
                Long.class
        );
        restTestClient.patch().uri("/api/v1/admin/reports/" + noOutletReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("status", "DISMISSED", "deskStatusAction", "SET_AVAILABLE"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("DISMISSED")
                .jsonPath("$.currentDeskStatus").isEqualTo("NO_OUTLET");
    }

    @Test
    void demotedAdminAndReassignedStaffTokensAreRejectedImmediately() {
        String adminToken = loginAsAdmin();

        byte[] createdAdminBody = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "admin_demote_test",
                        "password", "AdminDemote@2026",
                        "role", "ADMIN",
                        "displayName", "Demote Test Admin"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long demoteAdminId = jsonMapper.readTree(createdAdminBody).get("id").asLong();
        String demoteeToken = loginAndGetToken("admin_demote_test", "AdminDemote@2026");

        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + demoteeToken)
                .exchange()
                .expectStatus().isOk();

        // Demote admin_demote_test from ADMIN to STUDENT
        restTestClient.patch().uri("/api/v1/admin/users/" + demoteAdminId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("role", "STUDENT", "studentCode", "20239901"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.role").isEqualTo("STUDENT");

        // Demoted token must immediately receive 401 on admin, staff, and /auth/me endpoints
        restTestClient.get().uri("/api/v1/admin/overview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + demoteeToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + demoteeToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + demoteeToken)
                .exchange()
                .expectStatus().isUnauthorized();

        // Staff counter reassignment must invalidate prior counter-scoped token
        byte[] createdStaffBody = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_reassign_test",
                        "password", "StaffReassign@2026",
                        "role", "STAFF",
                        "displayName", "Staff Reassign Test",
                        "counterCode", "D9-T1"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long staffId = jsonMapper.readTree(createdStaffBody).get("id").asLong();
        String staffToken = loginAndGetToken("staff_reassign_test", "StaffReassign@2026");

        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isOk();

        restTestClient.patch().uri("/api/v1/admin/users/" + staffId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterCode", "TC-T1"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.counterCode").isEqualTo("TC-T1");

        restTestClient.get().uri("/api/v1/staff/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + staffToken)
                .exchange()
                .expectStatus().isUnauthorized();

        // Staff transitioning from counterCode=null -> D9-T1 AND password reset must invalidate prior tokens
        byte[] unassignedStaffBody = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_unassigned_test",
                        "password", "StaffUnassigned@2026",
                        "role", "STAFF",
                        "displayName", "Staff Unassigned Test"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long unassignedStaffId = jsonMapper.readTree(unassignedStaffBody).get("id").asLong();
        String unassignedToken = loginAndGetToken("staff_unassigned_test", "StaffUnassigned@2026");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + unassignedToken)
                .exchange()
                .expectStatus().isOk();

        restTestClient.patch().uri("/api/v1/admin/users/" + unassignedStaffId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("counterCode", "D9-T1"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.counterCode").isEqualTo("D9-T1");

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + unassignedToken)
                .exchange()
                .expectStatus().isUnauthorized();

        String preResetToken = loginAndGetToken("staff_unassigned_test", "StaffUnassigned@2026");
        restTestClient.patch().uri("/api/v1/admin/users/" + unassignedStaffId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("password", "StaffReset!2026"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + preResetToken)
                .exchange()
                .expectStatus().isUnauthorized();

        String postResetToken = loginAndGetToken("staff_unassigned_test", "StaffReset!2026");
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + postResetToken)
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void concurrentMutualAdminDisableAllowsOnlyOneAndPreservesAtLeastOneActiveAdmin()
            throws InterruptedException {
        String adminToken = loginAsAdmin();
        byte[] createdAdminBody = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "admin_race_2",
                        "password", "AdminRace@2026",
                        "role", "ADMIN",
                        "displayName", "Admin Race 2"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long adminRace2Id = jsonMapper.readTree(createdAdminBody).get("id").asLong();
        long adminHustId = Objects.requireNonNull(jdbcTemplate.queryForObject(
                "SELECT id FROM app_users WHERE username = 'admin_hust'",
                Long.class
        ), "Missing admin_hust id");

        Integer activeAdminsBefore = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE role = 'ROLE_ADMIN' AND enabled = TRUE",
                Integer.class
        );
        assertThat(activeAdminsBefore).isEqualTo(2);

        CountDownLatch readyGate = new CountDownLatch(2);
        CountDownLatch startGate = new CountDownLatch(1);
        AdminUserPatchRequest disableRequest = new AdminUserPatchRequest(null, null, null, null, null, null, false);
        Executor raceExecutor = RaceExecutors.virtualThreadPerTask("admin-disable-race");

        CompletableFuture<DisableOutcome> future1 = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return executeDisable(adminRace2Id, disableRequest, "admin_hust");
        }, raceExecutor);
        CompletableFuture<DisableOutcome> future2 = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return executeDisable(adminHustId, disableRequest, "admin_race_2");
        }, raceExecutor);

        assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
        startGate.countDown();
        CompletableFuture.allOf(future1, future2).join();
        List<DisableOutcome> outcomes = List.of(future1.join(), future2.join());

        long successCount = outcomes.stream().filter(o -> o.status() == 200).count();
        long conflictCount = outcomes.stream()
                .filter(o -> o.status() == 409 && "INVALID_STATE_TRANSITION".equals(o.code()))
                .count();
        assertThat(successCount).isEqualTo(1L);
        assertThat(conflictCount).isEqualTo(1L);

        Integer activeAdminsAfter = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE role = 'ROLE_ADMIN' AND enabled = TRUE",
                Integer.class
        );
        assertThat(activeAdminsAfter).isGreaterThanOrEqualTo(1);
        assertThat(activeAdminsAfter).isEqualTo(1);
    }

    @Test
    void rejectsShortDisplayNameAndNullBytesAcrossAdminEndpoints() {
        String adminToken = loginAsAdmin();

        restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_tc_test",
                        "password", "StrongPass@2026",
                        "role", "STAFF",
                        "displayName", " A ",
                        "counterCode", "D9-T1"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_tc_test",
                        "password", "StrongPass@2026",
                        "role", "STAFF",
                        "displayName", "Staff\u0000Name",
                        "counterCode", "D9-T1"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        byte[] usersBody = restTestClient.get().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long staffUserId = findUserId(jsonMapper.readTree(usersBody).get("users"), "staff_d9");

        restTestClient.patch().uri("/api/v1/admin/users/" + staffUserId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", " A "))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.patch().uri("/api/v1/admin/users/" + staffUserId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "Staff\u0000D9"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.patch().uri("/api/v1/admin/buildings/C7")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("nameVi", "Nha\u0000C7"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        byte[] reportsBody = restTestClient.get().uri("/api/v1/admin/reports?status=OPEN")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode d7Report = findReportByDesk(jsonMapper.readTree(reportsBody).get("reports"), "D9-501", "D7");
        long d7ReportId = d7Report.get("id").asLong();

        restTestClient.patch().uri("/api/v1/admin/reports/" + d7ReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Fixed\u0000note"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void coversBuildingsEndpointErrorBranchesAndConcurrentPatchUserSafety()
            throws InterruptedException {
        String adminToken = loginAsAdmin();

        // GET /api/v1/admin/buildings returns seeded buildings with no-store
        restTestClient.get().uri("/api/v1/admin/buildings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.buildings.length()").isEqualTo(14);

        // Empty PATCH /buildings/{code} -> 400 VALIDATION_ERROR; unknown building -> 404 NOT_FOUND
        restTestClient.patch().uri("/api/v1/admin/buildings/C7")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of())
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.patch().uri("/api/v1/admin/buildings/NO_SUCH")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("powerLinkEnabled", true))
                .exchange()
                .expectStatus().isNotFound();

        // 73-byte password on POST /users -> 400 VALIDATION_ERROR
        String seventyThreeBytePassword = "a".repeat(71) + "\u00E9";
        restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_concurrent_patch",
                        "password", seventyThreeBytePassword,
                        "role", "STAFF",
                        "displayName", "Oversized Staff",
                        "counterCode", "D9-T1"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Self-demote & last-admin demote -> 409 INVALID_STATE_TRANSITION
        byte[] usersBody = restTestClient.get().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long adminHustId = findUserId(jsonMapper.readTree(usersBody).get("users"), "admin_hust");

        restTestClient.patch().uri("/api/v1/admin/users/" + adminHustId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("role", "STAFF", "counterCode", "D9-T1"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // Empty PATCH /users/{id} -> 400 VALIDATION_ERROR
        restTestClient.patch().uri("/api/v1/admin/users/" + adminHustId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of())
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Triage validation: OPEN target -> 400; double-triage -> 409
        byte[] reportsBody = restTestClient.get().uri("/api/v1/admin/reports?status=OPEN")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long reportId = findReportByDesk(jsonMapper.readTree(reportsBody).get("reports"), "D9-501", "D7")
                .get("id").asLong();

        restTestClient.patch().uri("/api/v1/admin/reports/" + reportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("status", "OPEN", "deskStatusAction", "KEEP"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.patch().uri("/api/v1/admin/reports/" + reportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("status", "DISMISSED", "deskStatusAction", "KEEP"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.patch().uri("/api/v1/admin/reports/" + reportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("status", "RESOLVED", "deskStatusAction", "KEEP"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        // Concurrent disjoint PATCH /users/{id} updates must not suffer lost updates.
        byte[] staffRes = restTestClient.post().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "username", "staff_concurrent_patch",
                        "password", "Concurrent@2026",
                        "role", "STAFF",
                        "displayName", "Initial Staff",
                        "counterCode", "D9-T1"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult()
                .getResponseBody();
        long targetUserId = jsonMapper.readTree(staffRes).get("id").asLong();

        CountDownLatch readyGate = new CountDownLatch(2);
        CountDownLatch startGate = new CountDownLatch(1);
        Executor patchExecutor = RaceExecutors.virtualThreadPerTask("admin-patch-race");
        CompletableFuture<AdminUserView> nameFuture = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return adminService.patchUser(
                    targetUserId,
                    new AdminUserPatchRequest(null, null, "Updated Staff Name", null, null, null, null),
                    "admin_hust"
            );
        }, patchExecutor);
        CompletableFuture<AdminUserView> disableFuture = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return adminService.patchUser(
                    targetUserId,
                    new AdminUserPatchRequest(null, null, null, null, null, null, false),
                    "admin_hust"
            );
        }, patchExecutor);
        assertThat(readyGate.await(5L, TimeUnit.SECONDS)).isTrue();
        startGate.countDown();
        CompletableFuture.allOf(nameFuture, disableFuture).join();

        byte[] finalUsersBody = restTestClient.get().uri("/api/v1/admin/users")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        JsonNode updatedUser = findUser(
                jsonMapper.readTree(finalUsersBody).get("users"),
                "staff_concurrent_patch"
        );
        assertThat(updatedUser.get("displayName").asString()).isEqualTo("Updated Staff Name");
        assertThat(updatedUser.get("enabled").asBoolean()).isFalse();
    }

    @Test
    void togglesLendingSettingsAndPersistsAcrossReads() {
        String adminToken = loginAsAdmin();

        restTestClient.get().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.allowWalkInUnregisteredCheckout").isEqualTo(false)
                .jsonPath("$.maxRestockDelta").isEqualTo(50);

        restTestClient.patch().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("maxLoanDurationMinutes", 100))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("maxLoanDurationMinutes");

        restTestClient.patch().uri("/api/v1/admin/lending-settings")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("allowWalkInUnregisteredCheckout", true))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.allowWalkInUnregisteredCheckout").isEqualTo(true)
                .jsonPath("$.updatedBy").isEqualTo("admin_hust");
    }

    @Test
    void resolvedKeepOnCrowdOverridePreservesAutoResetAndStateChangingTriageClosesSiblings() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "IN_USE", "note", "Seat occupied 1"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "IN_USE", "note", "Seat occupied 2"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE")
                .jsonPath("$.freePorts").isEqualTo(0);

        List<Long> openReportIds = jdbcTemplate.queryForList(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND status = 'OPEN' ORDER BY id ASC",
                Long.class,
                deskA2Id
        );
        assertThat(openReportIds).hasSize(2);

        // RESOLVED + KEEP must preserve crowd_override_status & expiry so sweeper still resets later.
        restTestClient.patch().uri("/api/v1/admin/reports/" + openReportIds.getFirst())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Keep temporary crowd occupancy until TTL"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RESOLVED")
                .jsonPath("$.currentDeskStatus").isEqualTo("IN_USE");

        String overrideAfterKeep = jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?",
                String.class,
                deskA2Id
        );
        OffsetDateTime expiryAfterKeep = jdbcTemplate.queryForObject(
                "SELECT crowd_override_expires_at FROM desks WHERE id = ?",
                OffsetDateTime.class,
                deskA2Id
        );
        assertThat(overrideAfterKeep).isEqualTo("IN_USE");
        assertThat(expiryAfterKeep).isNotNull();

        jdbcTemplate.update(
                "UPDATE desks SET crowd_override_expires_at = ? WHERE id = ?",
                OffsetDateTime.ofInstant(clock.instant().minusSeconds(60L), ZoneOffset.UTC),
                deskA2Id
        );
        deskAutoResetSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, deskA2Id
        )).isEqualTo("AVAILABLE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT free_ports FROM desks WHERE id = ?", Integer.class, deskA2Id
        )).isEqualTo(2);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?", String.class, deskA2Id
        )).isNull();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_reports WHERE desk_id = ? AND status = 'OPEN'",
                Integer.class,
                deskA2Id
        )).isZero();

        // State-changing triage (SET_AVAILABLE) closes sibling OPEN reports on the same desk.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Fault 1"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Fault 2"))
                .exchange()
                .expectStatus().isOk();

        List<Long> maintOpenIds = jdbcTemplate.queryForList(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND status = 'OPEN' ORDER BY id ASC",
                Long.class,
                deskA2Id
        );
        assertThat(maintOpenIds).hasSize(2);

        restTestClient.patch().uri("/api/v1/admin/reports/" + maintOpenIds.getFirst())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "Checked outlet works"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_reports WHERE desk_id = ? AND status = 'OPEN'",
                Integer.class,
                deskA2Id
        )).isZero();
    }

    @Test
    void resolvedKeepMaintenanceDismissedKeepWithActiveSessionAndSplitReportsWorkSafely() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );

        // 1. Two MAINTENANCE reports set temporary crowd override; RESOLVED + KEEP keeps TTL auto-reset alive.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Port loose 1"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Port loose 2"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);

        List<Long> maintOpenIds = jdbcTemplate.queryForList(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND status = 'OPEN' ORDER BY id ASC",
                Long.class,
                deskA2Id
        );
        assertThat(maintOpenIds).hasSize(2);

        restTestClient.patch().uri("/api/v1/admin/reports/" + maintOpenIds.getFirst())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Monitor until crowd TTL"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.currentDeskStatus").isEqualTo("MAINTENANCE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?",
                String.class,
                deskA2Id
        )).isEqualTo("MAINTENANCE");

        jdbcTemplate.update(
                "UPDATE desks SET crowd_override_expires_at = ? WHERE id = ?",
                OffsetDateTime.ofInstant(clock.instant().minusSeconds(60L), ZoneOffset.UTC),
                deskA2Id
        );
        deskAutoResetSweeper.sweepOnce();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desks WHERE id = ?", String.class, deskA2Id
        )).isEqualTo("AVAILABLE");
        // OPEN MAINTENANCE sibling stays OPEN (with consensus deactivated) after override expiry.
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE desk_id = ? AND student_code = '20261102'",
                String.class,
                deskA2Id
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE desk_id = ? AND student_code = '20261102'",
                Boolean.class,
                deskA2Id
        )).isFalse();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE desk_id = ? AND student_code = '20261102'",
                String.class,
                deskA2Id
        )).isNull();

        // 2. Active session + DISMISSED + KEEP preserves active session and IN_USE status while clearing override.
        OffsetDateTime sessionStart = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        OffsetDateTime sessionReset = sessionStart.plusMinutes(90L);
        jdbcTemplate.update(
                "INSERT INTO desk_sessions (desk_id, student_code, shift_id, port_count, status,"
                        + " checked_in_at, auto_reset_at) VALUES (?, ?, 1, 2, 'ACTIVE', ?, ?)",
                deskA2Id,
                "20261101",
                sessionStart,
                sessionReset
        );
        jdbcTemplate.update(
                "UPDATE desks SET status = 'IN_USE', free_ports = 0,"
                        + " crowd_override_status = 'IN_USE', crowd_override_expires_at = ? WHERE id = ?",
                sessionReset,
                deskA2Id
        );
        jdbcTemplate.update(
                "UPDATE outlet_ports SET status = 'IN_USE' WHERE desk_id = ?",
                deskA2Id
        );

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "False alarm"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Holder check"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("IN_USE");

        Long activeDeskReportId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        restTestClient.patch().uri("/api/v1/admin/reports/" + activeDeskReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Active check-in holder present"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.currentDeskStatus").isEqualTo("IN_USE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_sessions WHERE desk_id = ? AND status = 'ACTIVE'",
                Integer.class,
                deskA2Id
        )).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?",
                String.class,
                deskA2Id
        )).isNull();

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/leave")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101"))
                .exchange()
                .expectStatus().isOk();

        // 3. Split IN_USE + MAINTENANCE reports -> RESOLVED + SET_MAINTENANCE closes sibling OPEN report.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "IN_USE", "note", "Someone seated"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE");

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Socket dead"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("AVAILABLE");

        Long splitMaintReportId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' "
                        + "AND status = 'OPEN' ORDER BY id DESC LIMIT 1",
                Long.class,
                deskA2Id
        );
        restTestClient.patch().uri("/api/v1/admin/reports/" + splitMaintReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_MAINTENANCE",
                        "resolutionNote", "Confirmed dead outlet"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.currentDeskStatus").isEqualTo("MAINTENANCE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM desk_reports WHERE desk_id = ? AND status = 'OPEN'",
                Integer.class,
                deskA2Id
        )).isZero();
    }

    @Test
    void nonMaintenanceTriagePreservesOpenMaintenanceSibling() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Sparking socket"))
                .exchange()
                .expectStatus().isOk();

        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "IN_USE", "note", "Occupied"))
                .exchange()
                .expectStatus().isOk();

        Long inUseReportId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + inUseReportId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "False occupancy report"
                ))
                .exchange()
                .expectStatus().isOk();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE desk_id = ? AND student_code = '20261101'",
                String.class,
                deskA2Id
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE desk_id = ? AND student_code = '20261101'",
                Boolean.class,
                deskA2Id
        )).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE desk_id = ? AND student_code = '20261101'",
                String.class,
                deskA2Id
        )).isNull();
    }

    @Test
    void dismissedKeepPreservesMaintenanceSiblingAndReevaluatesRemainingConsensus() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        String studentTokenC = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261103"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );

        // 1. Two MAINTENANCE reports (A="bogus", B="real") -> consensus sets desk MAINTENANCE.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "bogus"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "real"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE")
                .jsonPath("$.freePorts").isEqualTo(0);

        Long reportAId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        Long reportBId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );

        // DISMISSED + KEEP clears override (1 remaining < 2) while leaving B OPEN in the admin queue.
        restTestClient.patch().uri("/api/v1/admin/reports/" + reportAId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Bogus report dismissed"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("DISMISSED")
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?", String.class, deskA2Id
        )).isNull();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT consensus_active FROM desk_reports WHERE id = ?", Boolean.class, reportBId
        )).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isNull();

        byte[] openQueueBody = restTestClient.get().uri("/api/v1/admin/reports?status=OPEN")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        assertThat(hasReportWithId(jsonMapper.readTree(openQueueBody).get("reports"), reportBId)).isTrue();

        // 2. With 3 active MAINTENANCE reports (B + A_new + C), dismissing A_new leaves 2 >= threshold.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Duplicate A"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE");
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenC)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261103", "reportedStatus", "MAINTENANCE", "note", "Confirmed C"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("MAINTENANCE");

        Long reportANewId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        Long reportCId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261103' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + reportANewId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "KEEP",
                        "resolutionNote", "Dismissing duplicate A while B and C remain"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("DISMISSED")
                .jsonPath("$.currentDeskStatus").isEqualTo("MAINTENANCE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT crowd_override_status FROM desks WHERE id = ?", String.class, deskA2Id
        )).isEqualTo("MAINTENANCE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, reportCId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isNull();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, reportCId
        )).isNull();
    }

    @Test
    void dismissedSetAvailableAndSetMaintenanceNeverCloseOpenMaintenanceSiblings() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        String studentTokenC = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261103"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );
        Long deskA3Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A3'",
                Long.class
        );

        // 1. DISMISSED + SET_AVAILABLE: dismisses IN_USE sibling C, preserves MAINTENANCE sibling B.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Fault A"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Fault B"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenC)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261103", "reportedStatus", "IN_USE", "note", "Occupied C"))
                .exchange()
                .expectStatus().isOk();

        Long reportAId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        Long reportBId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        Long reportCId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261103' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + reportAId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "Dismiss A and reopen desk"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("DISMISSED")
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, reportCId
        )).isEqualTo("DISMISSED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, reportBId
        )).isNull();

        byte[] openQueueBody = restTestClient.get().uri("/api/v1/admin/reports?status=OPEN")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        assertThat(hasReportWithId(jsonMapper.readTree(openQueueBody).get("reports"), reportBId)).isTrue();

        // 2. DISMISSED + SET_MAINTENANCE on A3: desk becomes MAINTENANCE while B remains OPEN.
        restTestClient.post().uri("/api/v1/desks/" + deskA3Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Fault A3-A"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA3Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Fault A3-B"))
                .exchange()
                .expectStatus().isOk();

        Long a3ReportAId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA3Id
        );
        Long a3ReportBId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA3Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + a3ReportAId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "DISMISSED",
                        "deskStatusAction", "SET_MAINTENANCE",
                        "resolutionNote", "Dismiss A3-A but keep desk in maintenance"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("DISMISSED")
                .jsonPath("$.currentDeskStatus").isEqualTo("MAINTENANCE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, a3ReportBId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, a3ReportBId
        )).isNull();
    }

    @Test
    void resolvedSetAvailableAndSetMaintenanceCloseMaintenanceSiblingsOnlyWhenResolved() {
        String adminToken = loginAsAdmin();
        String studentTokenA = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261101"
        );
        String studentTokenB = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20261102"
        );
        Long deskA2Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A2'",
                Long.class
        );
        Long deskA3Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A3'",
                Long.class
        );
        Long deskA4Id = jdbcTemplate.queryForObject(
                "SELECT d.id FROM desks d JOIN rooms r ON r.id = d.room_id "
                        + "WHERE r.code = 'D9-306' AND d.desk_code = 'A4'",
                Long.class
        );

        // 1. RESOLVED + SET_AVAILABLE on MAINTENANCE report closes sibling MAINTENANCE report.
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Broken A"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA2Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Broken B"))
                .exchange()
                .expectStatus().isOk();
        Long a2ReportAId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );
        Long a2ReportBId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA2Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + a2ReportAId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "Repaired outlet"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RESOLVED")
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, a2ReportBId
        )).isEqualTo("DISMISSED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, a2ReportBId
        )).isEqualTo("admin_hust");

        // 2. RESOLVED + SET_AVAILABLE on IN_USE report preserves unrelated OPEN MAINTENANCE sibling.
        restTestClient.post().uri("/api/v1/desks/" + deskA3Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Sparking"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA3Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "IN_USE", "note", "Someone seated"))
                .exchange()
                .expectStatus().isOk();
        Long a3MaintId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA3Id
        );
        Long a3InUseId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA3Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + a3InUseId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_AVAILABLE",
                        "resolutionNote", "Seat vacated"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RESOLVED")
                .jsonPath("$.currentDeskStatus").isEqualTo("AVAILABLE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, a3MaintId
        )).isEqualTo("OPEN");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, a3MaintId
        )).isNull();

        // 3. RESOLVED + SET_MAINTENANCE closes sibling MAINTENANCE report.
        restTestClient.post().uri("/api/v1/desks/" + deskA4Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261101", "reportedStatus", "MAINTENANCE", "note", "Dead A"))
                .exchange()
                .expectStatus().isOk();
        restTestClient.post().uri("/api/v1/desks/" + deskA4Id + "/report")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + studentTokenB)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("studentCode", "20261102", "reportedStatus", "MAINTENANCE", "note", "Dead B"))
                .exchange()
                .expectStatus().isOk();
        Long a4ReportAId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261101' AND status = 'OPEN'",
                Long.class,
                deskA4Id
        );
        Long a4ReportBId = jdbcTemplate.queryForObject(
                "SELECT id FROM desk_reports WHERE desk_id = ? AND student_code = '20261102' AND status = 'OPEN'",
                Long.class,
                deskA4Id
        );

        restTestClient.patch().uri("/api/v1/admin/reports/" + a4ReportAId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "status", "RESOLVED",
                        "deskStatusAction", "SET_MAINTENANCE",
                        "resolutionNote", "Confirmed dead"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.status").isEqualTo("RESOLVED")
                .jsonPath("$.currentDeskStatus").isEqualTo("MAINTENANCE");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM desk_reports WHERE id = ?", String.class, a4ReportBId
        )).isEqualTo("DISMISSED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT resolved_by FROM desk_reports WHERE id = ?", String.class, a4ReportBId
        )).isEqualTo("admin_hust");
    }

    private static void awaitLatch(CountDownLatch latch) {
        try {
            assertThat(latch.await(5L, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException ex) {
            throw new IllegalStateException("Interrupted while waiting for start gate", ex);
        }
    }

    private DisableOutcome executeDisable(long targetUserId, AdminUserPatchRequest request, String actorUsername) {
        try {
            AdminUserView view = adminService.patchUser(targetUserId, request, actorUsername);
            return new DisableOutcome(view.enabled() ? 500 : 200, "OK");
        } catch (ConflictException ex) {
            return new DisableOutcome(ex.getStatus().value(), ex.getCode());
        }
    }

    private String loginAsAdmin() {
        return loginAndGetToken("admin_hust", securityProperties.adminBootstrapPassword());
    }

    private String loginAndGetToken(String username, String password) {
        byte[] body = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult()
                .getResponseBody();
        return jsonMapper.readTree(body).get("token").asString();
    }

    private JsonNode findBuilding(JsonNode buildings, String code) {
        for (JsonNode b : buildings) {
            if (code.equals(b.get("code").asString())) {
                return b;
            }
        }
        throw new AssertionError("Missing building " + code);
    }

    private long findUserId(JsonNode users, String username) {
        return findUser(users, username).get("id").asLong();
    }

    private JsonNode findUser(JsonNode users, String username) {
        for (JsonNode u : users) {
            if (username.equals(u.get("username").asString())) {
                return u;
            }
        }
        throw new AssertionError("Missing user " + username);
    }

    private JsonNode findReportByDesk(JsonNode reports, String roomCode, String deskCode) {
        for (JsonNode report : reports) {
            if (roomCode.equals(report.get("roomCode").asString())
                    && deskCode.equals(report.get("deskCode").asString())) {
                return report;
            }
        }
        throw new AssertionError("Missing report for " + roomCode + " " + deskCode);
    }

    private boolean hasReportWithId(JsonNode reports, long reportId) {
        for (JsonNode report : reports) {
            if (report.get("id").asLong() == reportId) {
                return true;
            }
        }
        return false;
    }

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }

    private record DisableOutcome(int status, String code) {
    }
}
