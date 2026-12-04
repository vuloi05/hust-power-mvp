package vn.edu.hust.powerlink.outlet;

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
public class StudentDeskController {

    private final DeskLifecycleService deskLifecycleService;

    public StudentDeskController(DeskLifecycleService deskLifecycleService) {
        this.deskLifecycleService = deskLifecycleService;
    }

    @GetMapping("/students/{studentCode}/active-desk")
    public ResponseEntity<DeskSessionResponse> getActiveDesk(
            @PathVariable String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        return deskLifecycleService.getActiveDesk(studentCode, request, authentication)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/student/active-desk")
    public ResponseEntity<DeskSessionResponse> getCurrentStudentActiveDesk(
            @RequestParam(required = false) String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        return deskLifecycleService.getActiveDesk(studentCode, request, authentication)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }
}
