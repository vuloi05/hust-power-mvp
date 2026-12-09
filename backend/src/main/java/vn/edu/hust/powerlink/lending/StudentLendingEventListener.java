package vn.edu.hust.powerlink.lending;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
public class StudentLendingEventListener {

    private final StudentLendingEventBroker eventBroker;

    public StudentLendingEventListener(StudentLendingEventBroker eventBroker) {
        this.eventBroker = eventBroker;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onLendingStateChanged(LendingStateChangedEvent event) {
        eventBroker.publish(event);
    }
}
