package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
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
@RequestMapping({"/api/v1/loans", "/api/v1/student/loans"})
public class LoanController {

    private final LendingService lendingService;

    public LoanController(LendingService lendingService) {
        this.lendingService = lendingService;
    }

    @PostMapping("/{loanId}/extend")
    public ResponseEntity<LoanResponse> extendLoan(
            @PathVariable @Positive long loanId,
            @Valid @RequestBody ExtendLoanRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        LoanResponse response = lendingService.extendLoan(loanId, requestBody, request, authentication);
        return ResponseEntity.ok(response);
    }
}
