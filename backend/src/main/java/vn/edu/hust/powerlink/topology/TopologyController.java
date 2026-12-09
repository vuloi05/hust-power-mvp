package vn.edu.hust.powerlink.topology;

import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/topology")
public class TopologyController {

    private final BuildingTopologyService buildingTopologyService;

    public TopologyController(BuildingTopologyService buildingTopologyService) {
        this.buildingTopologyService = buildingTopologyService;
    }

    @GetMapping("/buildings")
    public ResponseEntity<List<BuildingSummaryResponse>> buildings() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(buildingTopologyService.getBuildingSummaries());
    }
}
