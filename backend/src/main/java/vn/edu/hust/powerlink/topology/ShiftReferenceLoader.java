package vn.edu.hust.powerlink.topology;

import java.util.List;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.CacheNames;

@Component
public class ShiftReferenceLoader {

    private final ClassShiftRepository classShiftRepository;

    public ShiftReferenceLoader(ClassShiftRepository classShiftRepository) {
        this.classShiftRepository = classShiftRepository;
    }

    // Separate Spring bean ensures @Cacheable proxies are never bypassed via self-invocation.
    @Cacheable(cacheNames = CacheNames.SHIFTS, key = "'all'")
    public List<ClassShiftEntity> loadAllShifts() {
        return List.copyOf(classShiftRepository.findAllByOrderBySortOrderAsc());
    }
}
