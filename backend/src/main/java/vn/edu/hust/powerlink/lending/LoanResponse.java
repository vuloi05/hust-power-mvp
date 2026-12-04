package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record LoanResponse(
        long loanId,
        String studentCode,
        String counterCode,
        String batterySerial,
        int batteryChargePercent,
        boolean hasExtensionCord,
        LoanStatus status,
        Instant checkedOutAt,
        Instant dueAt,
        Instant returnedAt,
        int extensionCount,
        int maxExtensions,
        String conditionNote
) {
}
