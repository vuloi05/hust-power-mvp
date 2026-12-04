package vn.edu.hust.powerlink.topology;

import java.util.List;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.config.CacheNames;

@Service
@Transactional(readOnly = true)
public class BuildingTopologyService {

    private final TopologyQueryRepository topologyQueryRepository;
    private final BuildingRepository buildingRepository;

    public BuildingTopologyService(
            TopologyQueryRepository topologyQueryRepository,
            BuildingRepository buildingRepository
    ) {
        this.topologyQueryRepository = topologyQueryRepository;
        this.buildingRepository = buildingRepository;
    }

    @Cacheable(cacheNames = CacheNames.BUILDINGS, key = "'all'")
    public List<BuildingSummaryResponse> getBuildingSummaries() {
        return List.copyOf(topologyQueryRepository.findBuildingSummaries());
    }

    public List<BuildingEntity> findAllBuildings() {
        return List.copyOf(buildingRepository.findAllByOrderByPowerlinkEnabledDescIdAsc());
    }
}
