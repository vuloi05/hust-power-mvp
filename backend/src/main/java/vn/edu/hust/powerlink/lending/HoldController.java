package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping({"/api/v1/holds", "/api/v1/student/holds"})
public class HoldController {

    private final LendingService lendingService;

    public HoldController(LendingService lendingService) {
        this.lendingService = lendingService;
    }

    @PostMapping
    public ResponseEntity<HoldResponse> createHold(
            @Valid @RequestBody CreateHoldRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        HoldResponse response = lendingService.createHold(requestBody, request, authentication);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @DeleteMapping("/{holdId}")
    public ResponseEntity<HoldResponse> cancelHold(
            @PathVariable @Positive long holdId,
            @RequestParam(required = false) String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        HoldResponse response = lendingService.cancelHold(holdId, studentCode, request, authentication);
        return ResponseEntity.ok(response);
    }
}
