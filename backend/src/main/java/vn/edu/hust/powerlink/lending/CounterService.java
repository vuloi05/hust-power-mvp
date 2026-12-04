package vn.edu.hust.powerlink.lending;

import java.util.Comparator;
import java.util.List;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.exception.SuggestedAlternative;
import vn.edu.hust.powerlink.common.util.CampusDistanceCalculator;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.CacheNames;

@Service
public class CounterService {

    private final CounterCacheReader counterCacheReader;
    private final LendingRepository lendingRepository;
    private final CacheManager cacheManager;

    public CounterService(
            CounterCacheReader counterCacheReader,
            LendingRepository lendingRepository,
            CacheManager cacheManager
    ) {
        this.counterCacheReader = counterCacheReader;
        this.lendingRepository = lendingRepository;
        this.cacheManager = cacheManager;
    }

    public List<CounterSummaryResponse> getCounters(String buildingCode) {
        InputGuards.rejectNullBytes("buildingCode", buildingCode);
        List<LendingRepository.CounterRow> allCounters = counterCacheReader.loadAllCountersCached();
        String normalizedBuilding = RoomCodeNormalizer.normalizeBuildingCode(buildingCode);

        return allCounters.stream()
                .filter(counter -> normalizedBuilding.isEmpty()
                        || counter.buildingCode().equalsIgnoreCase(normalizedBuilding))
                .map(counter -> toSummaryResponse(counter, allCounters))
                .toList();
    }

    public List<CounterSummaryResponse> getCountersUncached() {
        List<LendingRepository.CounterRow> allCounters = lendingRepository.findAllCounters();
        return allCounters.stream()
                .map(counter -> toSummaryResponse(counter, allCounters))
                .toList();
    }

    public CounterSummaryResponse getCounterSummaryUncached(long counterId) {
        List<LendingRepository.CounterRow> allCounters = lendingRepository.findAllCounters();
        LendingRepository.CounterRow target = allCounters.stream()
                .filter(counter -> counter.id() == counterId)
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Counter not found: " + counterId));
        return toSummaryResponse(target, allCounters);
    }

    public List<SuggestedAlternative> findSuggestedAlternatives(
            long excludedCounterId,
            boolean needExtensionCord
    ) {
        List<LendingRepository.CounterRow> allCounters = lendingRepository.findAllCounters();
        LendingRepository.CounterRow origin = allCounters.stream()
                .filter(counter -> counter.id() == excludedCounterId)
                .findFirst()
                .orElse(null);

        List<LendingRepository.CounterRow> candidates = allCounters.stream()
                .filter(counter -> counter.id() != excludedCounterId && counter.availableBatteries() > 0)
                .filter(counter -> !needExtensionCord || counter.availableExtensionCords() > 0)
                .toList();

        if (candidates.isEmpty() && needExtensionCord) {
            candidates = allCounters.stream()
                    .filter(counter -> counter.id() != excludedCounterId && counter.availableBatteries() > 0)
                    .toList();
        }

        return candidates.stream()
                .sorted(alternativeComparator(origin))
                .map(CounterService::toSuggestedAlternative)
                .toList();
    }

    public void evictCountersAfterCommit() {
        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.COUNTERS);
    }

    public void clearCounterCacheNow() {
        PostCommitCacheEvictor.clearNow(cacheManager, CacheNames.COUNTERS);
    }

    private CounterSummaryResponse toSummaryResponse(
            LendingRepository.CounterRow counter,
            List<LendingRepository.CounterRow> allCounters
    ) {
        SuggestedAlternative nearest = counter.availableBatteries() > 0
                ? null
                : allCounters.stream()
                        .filter(candidate -> candidate.id() != counter.id()
                                && candidate.availableBatteries() > 0)
                        .min(alternativeComparator(counter))
                        .map(CounterService::toSuggestedAlternative)
                        .orElse(null);

        return new CounterSummaryResponse(
                counter.id(),
                counter.code(),
                counter.buildingCode(),
                counter.floorNumber(),
                counter.locationNoteVi(),
                counter.locationNoteEn(),
                counter.locationNoteJa(),
                counter.availableBatteries(),
                counter.totalBatteries(),
                counter.availableExtensionCords(),
                counter.totalExtensionCords(),
                counter.spec(),
                nearest
        );
    }

    private static Comparator<LendingRepository.CounterRow> alternativeComparator(
            LendingRepository.CounterRow origin
    ) {
        if (origin == null) {
            return Comparator
                    .comparingInt((LendingRepository.CounterRow candidate) -> candidate.availableBatteries())
                    .reversed()
                    .thenComparingLong(candidate -> candidate.id());
        }
        return Comparator
                .comparingDouble((LendingRepository.CounterRow candidate) ->
                        CampusDistanceCalculator.distanceMeters(
                                origin.mapX(),
                                origin.mapZ(),
                                candidate.mapX(),
                                candidate.mapZ()
                        ))
                .thenComparingInt(candidate -> Math.abs(candidate.floorNumber() - origin.floorNumber()))
                .thenComparing(Comparator.comparingInt(
                        (LendingRepository.CounterRow candidate) -> candidate.availableBatteries()).reversed())
                .thenComparingLong(candidate -> candidate.id());
    }

    private static SuggestedAlternative toSuggestedAlternative(LendingRepository.CounterRow counter) {
        return new SuggestedAlternative(
                counter.id(),
                counter.code(),
                counter.buildingCode(),
                counter.floorNumber(),
                counter.availableBatteries(),
                counter.availableExtensionCords()
        );
    }
}
