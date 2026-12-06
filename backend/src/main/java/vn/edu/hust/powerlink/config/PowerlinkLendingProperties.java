package vn.edu.hust.powerlink.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.lending")
public record PowerlinkLendingProperties(int maxRestockDelta) {

    public static final int DEFAULT_MAX_RESTOCK_DELTA = 50;
    public static final int MIN_RESTOCK_DELTA = 1;
    public static final int MAX_RESTOCK_DELTA_BOUND = 500;

    @ConstructorBinding
    public PowerlinkLendingProperties {
        if (maxRestockDelta < MIN_RESTOCK_DELTA || maxRestockDelta > MAX_RESTOCK_DELTA_BOUND) {
            maxRestockDelta = DEFAULT_MAX_RESTOCK_DELTA;
        }
    }

    public PowerlinkLendingProperties() {
        this(DEFAULT_MAX_RESTOCK_DELTA);
    }
}
