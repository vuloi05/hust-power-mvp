package vn.edu.hust.powerlink.lending;

import java.util.List;

public record LendingPolicyResponse(
        List<Integer> allowedDurationsMinutes,
        int defaultDurationMinutes,
        int maxLoanDurationMinutes,
        int extensionWindowMinutes,
        int loanReminderMinutes
) {

    public LendingPolicyResponse {
        allowedDurationsMinutes = List.copyOf(allowedDurationsMinutes);
    }
}
