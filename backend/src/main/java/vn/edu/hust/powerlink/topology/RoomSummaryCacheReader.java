package vn.edu.hust.powerlink.topology;

import java.util.List;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.CacheNames;

@Component
public class RoomSummaryCacheReader {

    private final TopologyQueryRepository topologyQueryRepository;

    public RoomSummaryCacheReader(TopologyQueryRepository topologyQueryRepository) {
        this.topologyQueryRepository = topologyQueryRepository;
    }

    // Separate Spring bean ensures @Cacheable proxies intercept room summary lookups reliably.
    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "T(String).valueOf(#buildingId) + ':' + #deskMinPorts + ':' + #filterAvailable"
                    + " + ':' + T(String).valueOf(#outletType) + ':' + T(String).valueOf(#queryPattern)"
    )
    public List<RoomSummaryResponse> findRoomsCached(
            Long buildingId,
            int deskMinPorts,
            boolean filterAvailable,
            OutletType outletType,
            String queryPattern
    ) {
        return List.copyOf(topologyQueryRepository.findRoomSummaries(
                buildingId,
                deskMinPorts,
                filterAvailable,
                outletType,
                queryPattern
        ));
    }

    @Cacheable(
            cacheNames = CacheNames.ROOMS,
            key = "'excl:' + T(String).valueOf(#buildingId) + ':' + T(String).valueOf(#queryPattern)"
    )
    public int countExcludedViewOnlyRoomsCached(Long buildingId, String queryPattern) {
        return topologyQueryRepository.countExcludedViewOnlyRooms(buildingId, queryPattern);
    }
}
