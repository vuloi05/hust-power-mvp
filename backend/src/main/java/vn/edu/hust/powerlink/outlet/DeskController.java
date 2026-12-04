package vn.edu.hust.powerlink.outlet;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping({"/api/v1/desks", "/api/v1/student/desks"})
public class DeskController {

    private final DeskLifecycleService deskLifecycleService;

    public DeskController(DeskLifecycleService deskLifecycleService) {
        this.deskLifecycleService = deskLifecycleService;
    }

    @PostMapping("/{deskId}/check-in")
    public ResponseEntity<DeskSessionResponse> checkIn(
            @PathVariable @Positive long deskId,
            @Valid @RequestBody DeskCheckInRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        DeskSessionResponse response = deskLifecycleService.checkIn(
                deskId,
                requestBody,
                request,
                authentication
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/{deskId}/leave")
    public ResponseEntity<DeskSessionResponse> leave(
            @PathVariable @Positive long deskId,
            @Valid @RequestBody(required = false) DeskLeaveRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        DeskLeaveRequest effectiveBody = requestBody == null ? new DeskLeaveRequest(null, null) : requestBody;
        DeskSessionResponse response = deskLifecycleService.leave(
                deskId,
                effectiveBody,
                request,
                authentication
        );
        return ResponseEntity.ok(response);
    }

    @PostMapping("/{deskId}/report")
    public ResponseEntity<DeskNodeDto> report(
            @PathVariable @Positive long deskId,
            @Valid @RequestBody DeskReportRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        DeskNodeDto response = deskLifecycleService.report(
                deskId,
                requestBody,
                request,
                authentication
        );
        return ResponseEntity.ok(response);
    }
}
