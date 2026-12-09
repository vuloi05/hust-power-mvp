package vn.edu.hust.powerlink.lending;

import java.time.Instant;

public record StudentLendingEventPayload(
        LendingEventType eventType,
        String studentCode,
        Long holdId,
        Long loanId,
        String counterCode,
        String batterySerial,
        Instant occurredAt
) {

    public static StudentLendingEventPayload fromEvent(LendingStateChangedEvent event) {
        return new StudentLendingEventPayload(
                event.eventType(),
                event.studentCode(),
                event.holdId(),
                event.loanId(),
                event.counterCode(),
                event.batterySerial(),
                event.occurredAt()
        );
    }
}
