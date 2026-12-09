package vn.edu.hust.powerlink.outlet;

import java.util.List;
import java.util.Optional;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.CacheNames;

@Component
public class RoomMapCacheReader {

    private final DeskMutationRepository deskMutationRepository;

    public RoomMapCacheReader(DeskMutationRepository deskMutationRepository) {
        this.deskMutationRepository = deskMutationRepository;
    }

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'ctx:' + #normalizedRoomCode",
            unless = "#result == null"
    )
    public Optional<DeskMutationRepository.RoomContext> findRoomContextCached(String normalizedRoomCode) {
        return deskMutationRepository.findRoomContextByCode(normalizedRoomCode);
    }

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'nearby:' + #roomId"
    )
    public List<DeskMutationRepository.NearbyRoomCandidate> findNearbyAvailableRoomsCached(long roomId) {
        return List.copyOf(deskMutationRepository.findNearbyAvailableRooms(roomId));
    }

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'floorCtx:' + #buildingId + ':' + #floorNumber"
    )
    public List<DeskMutationRepository.RoomContext> findFloorRoomsCached(long buildingId, int floorNumber) {
        return List.copyOf(deskMutationRepository.findRoomContextsByBuildingAndFloor(buildingId, floorNumber));
    }
}
