package vn.edu.hust.powerlink.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.List;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@EnableCaching
public class CacheConfig {

    private static final int DEFAULT_MAX_SIZE = 1000;
    private static final Duration DEFAULT_TTL = Duration.ofSeconds(60);

    @Bean
    public CacheManager cacheManager() {
        CaffeineCacheManager manager = new CaffeineCacheManager();
        manager.setCacheNames(List.of(
                CacheNames.BUILDINGS,
                CacheNames.SHIFTS,
                CacheNames.ROOMS,
                CacheNames.COUNTERS
        ));
        // Null cache entries would mask freshly seeded/recovered records; disallow them explicitly.
        manager.setAllowNullValues(false);
        manager.setCaffeine(Caffeine.newBuilder()
                .maximumSize(DEFAULT_MAX_SIZE)
                .expireAfterWrite(DEFAULT_TTL)
                .recordStats());
        return manager;
    }
}
