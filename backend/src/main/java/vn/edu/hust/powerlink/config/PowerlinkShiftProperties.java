package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.shift")
public record PowerlinkShiftProperties(int earlyCheckInGraceMinutes) {

    public static final int DEFAULT_EARLY_CHECK_IN_GRACE_MINUTES = 15;
    private static final int MIN_GRACE_MINUTES = 0;
    private static final int MAX_GRACE_MINUTES = 60;

    @ConstructorBinding
    public PowerlinkShiftProperties {
        if (earlyCheckInGraceMinutes < MIN_GRACE_MINUTES || earlyCheckInGraceMinutes > MAX_GRACE_MINUTES) {
            earlyCheckInGraceMinutes = DEFAULT_EARLY_CHECK_IN_GRACE_MINUTES;
        }
    }

    public PowerlinkShiftProperties() {
        this(DEFAULT_EARLY_CHECK_IN_GRACE_MINUTES);
    }
}
