package vn.edu.hust.powerlink.lending;

import java.util.List;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.config.CacheNames;

@Component
public class CounterCacheReader {

    private final LendingRepository lendingRepository;

    public CounterCacheReader(LendingRepository lendingRepository) {
        this.lendingRepository = lendingRepository;
    }

    @Transactional(readOnly = true)
    @Cacheable(cacheNames = CacheNames.COUNTERS, key = "'all'")
    public List<LendingRepository.CounterRow> loadAllCountersCached() {
        return lendingRepository.findAllCounters();
    }
}
