package vn.edu.hust.powerlink.vision;

import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.security.AdminPrincipal;

@RestController
@Validated
@RequestMapping("/api/v1/admin/cameras")
public class VisionAdminController {

    private final VisionCameraService visionCameraService;

    public VisionAdminController(VisionCameraService visionCameraService) {
        this.visionCameraService = visionCameraService;
    }

    @PostMapping("/{roomCode}/toggle")
    public ResponseEntity<VisionCameraToggleResponse> toggleCamera(
            @PathVariable String roomCode,
            @Valid @RequestBody VisionCameraToggleRequest requestBody,
            Authentication authentication
    ) {
        String adminUsername = extractAdminUsername(authentication);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(visionCameraService.toggleCamera(roomCode, requestBody, adminUsername));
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
