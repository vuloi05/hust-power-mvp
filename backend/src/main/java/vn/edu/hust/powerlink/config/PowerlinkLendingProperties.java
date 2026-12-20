package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.lending")
public record PowerlinkLendingProperties(
        int maxRestockDelta,
        int maxLoanDurationMinutes,
        int extensionWindowMinutes,
        int loanReminderMinutes
) {

    public static final int DEFAULT_MAX_RESTOCK_DELTA = 50;
    public static final int MIN_RESTOCK_DELTA = 1;
    public static final int MAX_RESTOCK_DELTA_BOUND = 500;

    public static final int DEFAULT_MAX_LOAN_DURATION_MINUTES = 120;
    public static final int MIN_LOAN_DURATION_MINUTES = 30;
    public static final int LOAN_DURATION_STEP_MINUTES = 30;
    public static final int MIN_LOAN_DURATION_CEILING = 60;
    public static final int MAX_LOAN_DURATION_CEILING = 480;

    public static final int DEFAULT_EXTENSION_WINDOW_MINUTES = 120;
    public static final int MIN_EXTENSION_WINDOW_MINUTES = 1;
    public static final int MAX_EXTENSION_WINDOW_MINUTES = 480;

    public static final int DEFAULT_LOAN_REMINDER_MINUTES = 10;
    public static final int MIN_LOAN_REMINDER_MINUTES = 1;
    public static final int MAX_LOAN_REMINDER_MINUTES = 60;

    @ConstructorBinding
    public PowerlinkLendingProperties {
        if (maxRestockDelta < MIN_RESTOCK_DELTA || maxRestockDelta > MAX_RESTOCK_DELTA_BOUND) {
            maxRestockDelta = DEFAULT_MAX_RESTOCK_DELTA;
        }
        if (maxLoanDurationMinutes < MIN_LOAN_DURATION_CEILING
                || maxLoanDurationMinutes > MAX_LOAN_DURATION_CEILING) {
            maxLoanDurationMinutes = DEFAULT_MAX_LOAN_DURATION_MINUTES;
        } else if (maxLoanDurationMinutes % LOAN_DURATION_STEP_MINUTES != 0) {
            maxLoanDurationMinutes = snapLoanDurationMinutes(maxLoanDurationMinutes);
        }
        if (extensionWindowMinutes < MIN_EXTENSION_WINDOW_MINUTES
                || extensionWindowMinutes > MAX_EXTENSION_WINDOW_MINUTES) {
            extensionWindowMinutes = DEFAULT_EXTENSION_WINDOW_MINUTES;
        }
        if (loanReminderMinutes < MIN_LOAN_REMINDER_MINUTES
                || loanReminderMinutes > MAX_LOAN_REMINDER_MINUTES) {
            loanReminderMinutes = DEFAULT_LOAN_REMINDER_MINUTES;
        }
    }

    public static int snapLoanDurationMinutes(int rawMinutes) {
        if (rawMinutes <= MIN_LOAN_DURATION_MINUTES) {
            return MIN_LOAN_DURATION_MINUTES;
        }
        int capped = Math.min(rawMinutes, MAX_LOAN_DURATION_CEILING);
        int snapped = capped / LOAN_DURATION_STEP_MINUTES * LOAN_DURATION_STEP_MINUTES;
        return Math.max(MIN_LOAN_DURATION_MINUTES, snapped);
    }

    public PowerlinkLendingProperties(int maxRestockDelta) {
        this(
                maxRestockDelta,
                DEFAULT_MAX_LOAN_DURATION_MINUTES,
                DEFAULT_EXTENSION_WINDOW_MINUTES,
                DEFAULT_LOAN_REMINDER_MINUTES
        );
    }

    public PowerlinkLendingProperties() {
        this(
                DEFAULT_MAX_RESTOCK_DELTA,
                DEFAULT_MAX_LOAN_DURATION_MINUTES,
                DEFAULT_EXTENSION_WINDOW_MINUTES,
                DEFAULT_LOAN_REMINDER_MINUTES
        );
    }
}
