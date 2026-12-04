package vn.edu.hust.powerlink.lending;

import java.util.List;

public record LendingStatusResponse(
        HoldResponse activeHold,
        LoanResponse activeLoan,
        List<LoanResponse> history
) {
    public LendingStatusResponse {
        history = history == null ? List.of() : List.copyOf(history);
    }
}
