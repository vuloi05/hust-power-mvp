package vn.edu.hust.powerlink.lending;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.common.validation.StudentCode;

@RestController
@Validated
@RequestMapping("/api/v1/staff")
public class StaffLendingController {

    private final LendingService lendingService;

    public StaffLendingController(LendingService lendingService) {
        this.lendingService = lendingService;
    }

    @GetMapping("/loans")
    public ResponseEntity<List<LoanResponse>> listLoans(
            @RequestParam(required = false) @Positive Long counterId,
            @RequestParam(required = false) List<LoanStatus> status,
            @RequestParam(required = false) @StudentCode String studentCode
    ) {
        return ResponseEntity.ok(lendingService.listStaffLoans(counterId, status, studentCode));
    }

    @PostMapping("/loans/checkout")
    public ResponseEntity<LoanResponse> checkout(@Valid @RequestBody StaffCheckoutRequest requestBody) {
        LoanResponse response = lendingService.staffCheckout(requestBody);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/loans/{loanId}/return")
    public ResponseEntity<LoanResponse> returnLoan(
            @PathVariable @Positive long loanId,
            @Valid @RequestBody StaffReturnRequest requestBody
    ) {
        return ResponseEntity.ok(lendingService.staffReturn(loanId, requestBody));
    }

    @PostMapping("/loans/{loanId}/swap")
    public ResponseEntity<LoanResponse> swapLoan(
            @PathVariable @Positive long loanId,
            @Valid @RequestBody StaffSwapRequest requestBody
    ) {
        return ResponseEntity.ok(lendingService.staffSwap(loanId, requestBody));
    }

    @PostMapping("/counters/{counterId}/restock")
    public ResponseEntity<CounterSummaryResponse> restockCounter(
            @PathVariable @Positive long counterId,
            @Valid @RequestBody StaffRestockRequest requestBody
    ) {
        return ResponseEntity.ok(lendingService.staffRestock(counterId, requestBody));
    }
}
