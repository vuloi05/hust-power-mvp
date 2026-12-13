package vn.edu.hust.powerlink.vision;

import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/internal/v1/vision")
public class VisionInternalController {

    private final VisionInternalService visionInternalService;

    public VisionInternalController(VisionInternalService visionInternalService) {
        this.visionInternalService = visionInternalService;
    }

    @PostMapping("/events")
    public ResponseEntity<VisionEventAckResponse> ingestEvents(
            @Valid @RequestBody VisionEventsRequest request
    ) {
        return ResponseEntity.ok(visionInternalService.ingestEvents(request));
    }

    @PostMapping("/heartbeat")
    public ResponseEntity<VisionHeartbeatAckResponse> recordHeartbeat(
            @Valid @RequestBody VisionHeartbeatRequest request
    ) {
        return ResponseEntity.ok(visionInternalService.recordHeartbeat(request));
    }
}
