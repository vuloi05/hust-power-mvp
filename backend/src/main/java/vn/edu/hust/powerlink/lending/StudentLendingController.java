package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class StudentLendingController {

    private final LendingService lendingService;

    public StudentLendingController(LendingService lendingService) {
        this.lendingService = lendingService;
    }

    @GetMapping("/students/{studentCode}/lending-status")
    public ResponseEntity<LendingStatusResponse> getLendingStatus(
            @PathVariable String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        return ResponseEntity.ok(
                lendingService.getStudentLendingStatus(studentCode, request, authentication)
        );
    }

    @GetMapping("/student/lending-status")
    public ResponseEntity<LendingStatusResponse> getCurrentStudentLendingStatus(
            @RequestParam(required = false) String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        return ResponseEntity.ok(
                lendingService.getStudentLendingStatus(studentCode, request, authentication)
        );
    }
}
