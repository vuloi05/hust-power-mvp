package vn.edu.hust.powerlink.config;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

@Configuration(proxyBeanMethods = false)
public class TimeConfig {

    public static final ZoneId HUST_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @Bean
    public Clock clock(
            @Value("${powerlink.time.fixed-instant:}") String fixedInstant,
            Environment environment
    ) {
        if (fixedInstant != null && !fixedInstant.isBlank()) {
            if (environment != null && environment.acceptsProfiles(Profiles.of("prod"))) {
                throw new IllegalStateException("powerlink.time.fixed-instant must not be set in prod profile");
            }
            return Clock.fixed(Instant.parse(fixedInstant.trim()), HUST_ZONE);
        }
        return Clock.system(HUST_ZONE);
    }
}
