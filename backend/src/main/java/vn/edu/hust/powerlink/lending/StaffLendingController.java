package vn.edu.hust.powerlink.lending;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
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

    @GetMapping("/lending-settings")
    public ResponseEntity<StaffLendingSettingsResponse> getLendingSettings() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.getStaffLendingSettings());
    }

    @GetMapping("/loans")
    public ResponseEntity<List<LoanResponse>> listLoans(
            @RequestParam(required = false) @Positive Long counterId,
            @RequestParam(required = false) List<LoanStatus> status,
            @RequestParam(required = false) @StudentCode String studentCode,
            Authentication authentication
    ) {
        return ResponseEntity.ok(lendingService.listStaffLoans(counterId, status, studentCode, authentication));
    }

    @GetMapping("/loans/lookup")
    public ResponseEntity<List<StaffLoanLookupView>> lookupLoans(
            @RequestParam(required = false) @StudentCode String studentCode,
            @RequestParam(required = false) String loanQr,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.lookupCrossCounterLoans(studentCode, loanQr, authentication));
    }

    @GetMapping("/holds")
    public ResponseEntity<List<StaffHoldView>> listHolds(
            @RequestParam(required = false) @Positive Long counterId,
            @RequestParam(required = false) @StudentCode String studentCode,
            @RequestParam(required = false) HoldStatus status,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.listStaffHolds(counterId, studentCode, status, authentication));
    }

    @GetMapping("/checkout-preview")
    public ResponseEntity<StaffCheckoutPreviewResponse> previewCheckout(
            @RequestParam @Positive long counterId,
            @RequestParam @NotBlank @Size(max = 255) String studentCodeOrQr,
            @RequestParam(required = false) @Positive Long holdId,
            @RequestParam(required = false) Boolean needExtensionCord,
            @RequestParam(required = false) Integer requestedLoanMinutes,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.previewStaffCheckout(
                        counterId,
                        studentCodeOrQr,
                        holdId,
                        needExtensionCord,
                        requestedLoanMinutes,
                        authentication
                ));
    }

    @PostMapping("/holds/{holdId}/cancel")
    public ResponseEntity<HoldResponse> cancelHold(
            @PathVariable @Positive long holdId,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.staffCancelHold(holdId, authentication));
    }

    @PostMapping("/loans/checkout")
    public ResponseEntity<LoanResponse> checkout(
            @Valid @RequestBody StaffCheckoutRequest requestBody,
            Authentication authentication
    ) {
        LoanResponse response = lendingService.staffCheckout(requestBody, authentication);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/loans/{loanId}/return")
    public ResponseEntity<LoanResponse> returnLoan(
            @PathVariable @Positive long loanId,
            @Valid @RequestBody StaffReturnRequest requestBody,
            Authentication authentication
    ) {
        return ResponseEntity.ok(lendingService.staffReturn(loanId, requestBody, authentication));
    }

    @PostMapping("/loans/{loanId}/swap")
    public ResponseEntity<LoanResponse> swapLoan(
            @PathVariable @Positive long loanId,
            @Valid @RequestBody StaffSwapRequest requestBody,
            Authentication authentication
    ) {
        return ResponseEntity.ok(lendingService.staffSwap(loanId, requestBody, authentication));
    }

    @PostMapping("/counters/{counterId}/restock")
    public ResponseEntity<CounterSummaryResponse> restockCounter(
            @PathVariable @Positive long counterId,
            @Valid @RequestBody StaffRestockRequest requestBody,
            Authentication authentication
    ) {
        return ResponseEntity.ok(lendingService.staffRestock(counterId, requestBody, authentication));
    }

    @GetMapping("/counters/{counterId}/units")
    public ResponseEntity<List<BatteryUnitView>> listCounterUnits(
            @PathVariable @Positive long counterId,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.listCounterBatteryUnits(counterId, authentication));
    }

    @PatchMapping("/counters/{counterId}/units/{unitId}")
    public ResponseEntity<BatteryUnitView> updateCounterUnit(
            @PathVariable @Positive long counterId,
            @PathVariable @Positive long unitId,
            @Valid @RequestBody StaffBatteryUnitPatchRequest requestBody,
            Authentication authentication
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(lendingService.updateCounterBatteryUnit(counterId, unitId, requestBody, authentication));
    }
}
