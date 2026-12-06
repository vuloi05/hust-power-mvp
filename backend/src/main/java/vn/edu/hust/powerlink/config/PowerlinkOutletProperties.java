package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.outlet")
public record PowerlinkOutletProperties(
        int reportConsensusThreshold,
        int consensusWindowMinutes,
        int crowdOverrideTtlMinutes
) {

    public static final int DEFAULT_REPORT_CONSENSUS_THRESHOLD = 2;
    public static final int DEFAULT_CONSENSUS_WINDOW_MINUTES = 60;
    public static final int DEFAULT_CROWD_OVERRIDE_TTL_MINUTES = 45;

    @ConstructorBinding
    public PowerlinkOutletProperties {
        if (reportConsensusThreshold < 1) {
            reportConsensusThreshold = DEFAULT_REPORT_CONSENSUS_THRESHOLD;
        }
        if (consensusWindowMinutes < 1) {
            consensusWindowMinutes = DEFAULT_CONSENSUS_WINDOW_MINUTES;
        }
        if (crowdOverrideTtlMinutes < 1) {
            crowdOverrideTtlMinutes = DEFAULT_CROWD_OVERRIDE_TTL_MINUTES;
        }
    }

    public PowerlinkOutletProperties() {
        this(
                DEFAULT_REPORT_CONSENSUS_THRESHOLD,
                DEFAULT_CONSENSUS_WINDOW_MINUTES,
                DEFAULT_CROWD_OVERRIDE_TTL_MINUTES
        );
    }
}
