package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;

@RestController
@RequestMapping("/api/v1/me/lending")
public class StudentLendingSseController {

    private final StudentIdentityResolver studentIdentityResolver;
    private final StudentLendingEventBroker eventBroker;

    public StudentLendingSseController(
            StudentIdentityResolver studentIdentityResolver,
            StudentLendingEventBroker eventBroker
    ) {
        this.studentIdentityResolver = studentIdentityResolver;
        this.eventBroker = eventBroker;
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamLendingEvents(
            HttpServletRequest request,
            HttpServletResponse response,
            Authentication authentication
    ) {
        String studentCode = studentIdentityResolver.resolveCallerStudentCode(request, authentication);
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-transform");
        response.setHeader("Pragma", "no-cache");
        return eventBroker.subscribe(studentCode);
    }
}
