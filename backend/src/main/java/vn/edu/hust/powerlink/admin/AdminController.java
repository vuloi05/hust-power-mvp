package vn.edu.hust.powerlink.admin;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.outlet.ReportTriageStatus;
import vn.edu.hust.powerlink.security.AdminPrincipal;

@RestController
@Validated
@RequestMapping("/api/v1/admin")
public class AdminController {

    private final AdminService adminService;

    public AdminController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping("/overview")
    public ResponseEntity<AdminOverviewResponse> getOverview() {
        return ResponseEntity.ok(adminService.getOverview());
    }

    @GetMapping("/buildings")
    public ResponseEntity<AdminBuildingsResponse> getBuildings() {
        return ResponseEntity.ok(adminService.getBuildings());
    }

    @PatchMapping("/buildings/{buildingCode}")
    public ResponseEntity<AdminBuildingView> patchBuilding(
            @PathVariable String buildingCode,
            @Valid @RequestBody AdminBuildingPatchRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        return ResponseEntity.ok(adminService.patchBuilding(buildingCode, requestBody, adminUsername));
    }

    @GetMapping("/users")
    public ResponseEntity<AdminUsersResponse> getUsers() {
        return ResponseEntity.ok(adminService.getUsers());
    }

    @PostMapping("/users")
    public ResponseEntity<AdminUserView> createUser(
            @Valid @RequestBody AdminUserCreateRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        AdminUserView created = adminService.createUser(requestBody, adminUsername);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PatchMapping("/users/{id}")
    public ResponseEntity<AdminUserView> patchUser(
            @PathVariable @Positive long id,
            @Valid @RequestBody AdminUserPatchRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        return ResponseEntity.ok(adminService.patchUser(id, requestBody, adminUsername));
    }

    @GetMapping("/reports")
    public ResponseEntity<AdminReportsResponse> getReports(
            @RequestParam(required = false) ReportTriageStatus status
    ) {
        return ResponseEntity.ok(adminService.getReports(status));
    }

    @PatchMapping("/reports/{id}")
    public ResponseEntity<AdminReportView> triageReport(
            @PathVariable @Positive long id,
            @Valid @RequestBody AdminReportPatchRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        return ResponseEntity.ok(adminService.triageReport(id, requestBody, adminUsername));
    }

    @GetMapping("/lending-settings")
    public ResponseEntity<LendingSettingsView> getLendingSettings() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(adminService.getLendingSettings());
    }

    @PatchMapping("/lending-settings")
    public ResponseEntity<LendingSettingsView> patchLendingSettings(
            @Valid @RequestBody AdminLendingSettingsPatchRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(adminService.patchLendingSettings(requestBody, adminUsername));
    }

    private static String extractAdminUsername(Authentication authentication) {
        if (authentication != null
                && authentication.isAuthenticated()
                && authentication.getPrincipal() instanceof AdminPrincipal admin
                && admin.username() != null
                && !admin.username().isBlank()) {
            return admin.username();
        }
        throw new UnauthorizedStaffException("Admin authentication required.");
    }
}
