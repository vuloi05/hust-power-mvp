package vn.edu.hust.powerlink.vision;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.common.exception.RateLimitExceededException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.security.AdminPrincipal;
import vn.edu.hust.powerlink.security.RateLimitFilter;
import vn.edu.hust.powerlink.security.SecurityHeaders;
import vn.edu.hust.powerlink.security.StaffPrincipal;
import vn.edu.hust.powerlink.security.StudentPrincipal;

@RestController
@RequestMapping("/api/v1/rooms/{roomCode}")
public class VisionCameraController {

    private final VisionCameraService visionCameraService;
    private final VisionStreamProxyService streamProxyService;
    private final RoomVisionEventBroker eventBroker;
    private final ProblemResponseWriter problemResponseWriter;

    public VisionCameraController(
            VisionCameraService visionCameraService,
            VisionStreamProxyService streamProxyService,
            RoomVisionEventBroker eventBroker,
            ProblemResponseWriter problemResponseWriter
    ) {
        this.visionCameraService = visionCameraService;
        this.streamProxyService = streamProxyService;
        this.eventBroker = eventBroker;
        this.problemResponseWriter = problemResponseWriter;
    }

    @GetMapping("/camera")
    public ResponseEntity<RoomCameraResponse> getRoomCamera(@PathVariable String roomCode) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(visionCameraService.getRoomCamera(roomCode));
    }

    @GetMapping("/camera/stream")
    public void streamRoomCamera(
            @PathVariable String roomCode,
            HttpServletRequest request,
            HttpServletResponse response
    ) throws IOException {
        VisionRepository.RoomCameraRow camera;
        try {
            camera = visionCameraService.requireEnabledRoomCamera(roomCode);
        } catch (ResourceNotFoundException ex) {
            writeError(request, response, HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "resource-not-found");
            return;
        } catch (BadRequestException ex) {
            writeError(request, response, HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "validation-error");
            return;
        }
        streamProxyService.proxyStream(camera, request, response);
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamRoomEvents(
            @PathVariable String roomCode,
            HttpServletRequest request,
            HttpServletResponse response,
            Authentication authentication
    ) throws IOException {
        String userKey = resolveAuthenticatedUserKey(authentication);
        if (userKey == null) {
            writeError(
                    request,
                    response,
                    HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED_STAFF",
                    "unauthorized-staff"
            );
            return null;
        }

        VisionRepository.RoomCameraRow camera;
        try {
            camera = visionCameraService.requireEnabledRoomCamera(roomCode);
        } catch (ResourceNotFoundException ex) {
            writeError(request, response, HttpStatus.NOT_FOUND, "RESOURCE_NOT_FOUND", "resource-not-found");
            return null;
        } catch (BadRequestException ex) {
            writeError(request, response, HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "validation-error");
            return null;
        }

        try {
            SseEmitter emitter = eventBroker.subscribe(camera.roomCode(), userKey);
            response.setHeader("X-Accel-Buffering", "no");
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-transform");
            response.setHeader("Pragma", "no-cache");
            return emitter;
        } catch (RateLimitExceededException ex) {
            response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(ex.getRetryAfterSeconds()));
            response.setHeader(RateLimitFilter.HEADER_RATE_LIMIT_REMAINING, "0");
            writeError(
                    request,
                    response,
                    HttpStatus.TOO_MANY_REQUESTS,
                    "RATE_LIMIT_EXCEEDED",
                    "rate-limit-exceeded"
            );
            return null;
        }
    }

    private void writeError(
            HttpServletRequest request,
            HttpServletResponse response,
            HttpStatus status,
            String code,
            String typeSlug
    ) throws IOException {
        SecurityHeaders.applyMissing(response);
        problemResponseWriter.writeProblemResponse(response, request, status, code, typeSlug);
    }

    private static String resolveAuthenticatedUserKey(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return null;
        }
        Object principal = authentication.getPrincipal();
        if (principal instanceof StudentPrincipal student) {
            return "stu:" + student.studentCode();
        }
        if (principal instanceof StaffPrincipal staff) {
            return "staff:" + staff.username();
        }
        if (principal instanceof AdminPrincipal admin) {
            return "admin:" + admin.username();
        }
        String name = authentication.getName();
        if (name == null || name.isBlank() || "anonymousUser".equals(name)) {
            throw new UnauthorizedStaffException("Authentication required.");
        }
        return "user:" + name;
    }
}
