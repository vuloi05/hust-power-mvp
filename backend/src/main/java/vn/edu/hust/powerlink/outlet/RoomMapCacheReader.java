package vn.edu.hust.powerlink.outlet;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.topology.BuildingFloorSummaryDto;
import vn.edu.hust.powerlink.topology.TopologyQueryRepository;

@Component
public class RoomMapCacheReader {

    private final DeskMutationRepository deskMutationRepository;
    private final TopologyQueryRepository topologyQueryRepository;

    public RoomMapCacheReader(
            DeskMutationRepository deskMutationRepository,
            TopologyQueryRepository topologyQueryRepository
    ) {
        this.deskMutationRepository = deskMutationRepository;
        this.topologyQueryRepository = topologyQueryRepository;
    }

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'ctx:' + #normalizedRoomCode.toUpperCase(T(java.util.Locale).ROOT)",
            unless = "#result == null"
    )
    public Optional<DeskMutationRepository.RoomContext> findRoomContextCached(String normalizedRoomCode) {
        return deskMutationRepository.findRoomContextByCode(normalizedRoomCode.toUpperCase(Locale.ROOT));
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

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'floorMeta:' + #buildingId + ':' + #floorNumber",
            unless = "#result == null"
    )
    public Optional<BuildingFloorSummaryDto> findFloorMetaCached(long buildingId, int floorNumber) {
        return topologyQueryRepository.findBuildingFloorSummary(buildingId, floorNumber);
    }
}
