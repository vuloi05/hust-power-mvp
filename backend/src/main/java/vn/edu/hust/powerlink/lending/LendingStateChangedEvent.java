package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record LendingStateChangedEvent(
        String studentCode,
        LendingEventType eventType,
        Long holdId,
        Long loanId,
        String counterCode,
        String batterySerial,
        Instant occurredAt
) {
}
