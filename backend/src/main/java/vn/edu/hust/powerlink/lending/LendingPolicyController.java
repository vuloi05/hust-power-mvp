package vn.edu.hust.powerlink.lending;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/lending")
public class LendingPolicyController {

    private final LendingService lendingService;

    public LendingPolicyController(LendingService lendingService) {
        this.lendingService = lendingService;
    }

    @GetMapping("/policy")
    public ResponseEntity<LendingPolicyResponse> getPolicy() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(lendingService.getLendingPolicy());
    }
}
