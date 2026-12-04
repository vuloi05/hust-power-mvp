package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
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
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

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

    @AfterEach
    void restoreAdminTestState() {
        jdbcTemplate.update(
                "UPDATE app_users SET enabled = TRUE, role = 'ROLE_ADMIN' WHERE username = 'admin_hust'"
        );
        jdbcTemplate.update("UPDATE buildings SET powerlink_enabled = FALSE WHERE code = 'C7'");
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username IN ("
                        + "'staff_tc_test', 'admin_demote_test', 'staff_reassign_test',"
                        + " 'staff_unassigned_test', 'admin_race_2', 'staff_concurrent_patch')"
        );
        jdbcTemplate.update("DELETE FROM desk_reports WHERE student_code = '20225551'");
        jdbcTemplate.update("""
                UPDATE desks d
                SET status = 'MAINTENANCE',
                    free_ports = 0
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
        Cache buildingsCache = cacheManager.getCache(CacheNames.BUILDINGS);
        Cache roomsCache = cacheManager.getCache(CacheNames.ROOMS);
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
        Long adminHustId = jdbcTemplate.queryForObject(
                "SELECT id FROM app_users WHERE username = 'admin_hust'",
                Long.class
        );
        assertThat(adminHustId).isNotNull();

        Integer activeAdminsBefore = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE role = 'ROLE_ADMIN' AND enabled = TRUE",
                Integer.class
        );
        assertThat(activeAdminsBefore).isEqualTo(2);

        CountDownLatch readyGate = new CountDownLatch(2);
        CountDownLatch startGate = new CountDownLatch(1);
        AdminUserPatchRequest disableRequest = new AdminUserPatchRequest(null, null, null, null, null, null, false);

        CompletableFuture<DisableOutcome> future1 = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return executeDisable(adminRace2Id, disableRequest, "admin_hust");
        });
        CompletableFuture<DisableOutcome> future2 = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return executeDisable(adminHustId, disableRequest, "admin_race_2");
        });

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
        CompletableFuture<AdminUserView> nameFuture = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return adminService.patchUser(
                    targetUserId,
                    new AdminUserPatchRequest(null, null, "Updated Staff Name", null, null, null, null),
                    "admin_hust"
            );
        });
        CompletableFuture<AdminUserView> disableFuture = CompletableFuture.supplyAsync(() -> {
            readyGate.countDown();
            awaitLatch(startGate);
            return adminService.patchUser(
                    targetUserId,
                    new AdminUserPatchRequest(null, null, null, null, null, null, false),
                    "admin_hust"
            );
        });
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

    private void clearCache(String cacheName) {
        Cache cache = cacheManager.getCache(cacheName);
        if (cache != null) {
            cache.clear();
        }
    }

    private record DisableOutcome(int status, String code) {
    }
}
