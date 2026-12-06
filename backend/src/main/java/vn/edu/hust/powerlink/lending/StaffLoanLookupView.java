package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record StaffLoanLookupView(
        long loanId,
        String studentCode,
        long counterId,
        String counterCode,
        String batterySerial,
        LoanStatus status,
        Instant checkedOutAt,
        Instant dueAt,
        boolean hasExtensionCord
) {
}
