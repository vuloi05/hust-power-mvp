package vn.edu.hust.powerlink.vision;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;

@Component
public class VisionOverlayAssembler {

    private final JsonMapper jsonMapper = JsonMapper.builder().build();
    private final EffectiveDeskAvailabilityCalculator calculator;

    public VisionOverlayAssembler(EffectiveDeskAvailabilityCalculator calculator) {
        this.calculator = calculator;
    }

    public List<VisionDeskOverlayDto> buildOverlays(
            VisionRepository.RoomCameraRow camera,
            List<DeskMutationRepository.DeskWithHolderRow> desks,
            Map<Long, VisionRepository.VisionDeskRow> visionByDesk,
            Instant now
    ) {
        EffectiveDeskAvailabilityCalculator.CameraRuntimeState cameraState = camera.toRuntimeState();
        List<VisionDeskOverlayDto> overlays = new ArrayList<>(desks.size());
        for (DeskMutationRepository.DeskWithHolderRow row : desks) {
            DeskMutationRepository.DeskRow desk = row.desk();
            VisionRepository.VisionDeskRow visionRow = visionByDesk.get(desk.id());
            boolean hasActiveCheckIn = row.activeHolderCode() != null && !row.activeHolderCode().isBlank();
            EffectiveDeskAvailabilityCalculator.EffectiveDeskState effective = calculator.evaluateAt(
                    desk.status(),
                    desk.hasOutlet(),
                    desk.freePorts(),
                    hasActiveCheckIn,
                    null,
                    cameraState,
                    visionRow == null ? null : visionRow.toSnapshot(),
                    now
            );
            boolean monitored = visionRow != null && visionRow.monitored();
            List<List<Double>> polygon = parsePolygon(visionRow == null ? null : visionRow.polygonJson());
            VisionDeskStatus visionStatus = effective.visionStatus();
            boolean clearVisionMetadata = !monitored
                    || visionStatus == VisionDeskStatus.UNKNOWN
                    || visionStatus == VisionDeskStatus.UNMONITORED;
            Double confidence = !clearVisionMetadata && visionRow != null ? visionRow.confidence() : null;
            Instant observedAt = clearVisionMetadata ? null : effective.visionObservedAt();
            String advisoryFlag = clearVisionMetadata ? null : effective.advisoryFlag();
            overlays.add(new VisionDeskOverlayDto(
                    desk.id(),
                    desk.deskCode(),
                    monitored,
                    visionStatus,
                    effective.effectiveStatus(),
                    effective.provenance(),
                    confidence,
                    observedAt,
                    advisoryFlag,
                    polygon
            ));
        }
        return overlays;
    }

    public String serializePolygon(List<List<Double>> polygon) {
        if (polygon == null) {
            return null;
        }
        return jsonMapper.writeValueAsString(polygon);
    }

    public List<List<Double>> parsePolygon(String polygonJson) {
        if (polygonJson == null || polygonJson.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = jsonMapper.readTree(polygonJson);
            if (!root.isArray()) {
                return List.of();
            }
            List<List<Double>> points = new ArrayList<>();
            for (JsonNode pt : root) {
                if (pt.isArray() && pt.size() >= 2 && pt.get(0).isNumber() && pt.get(1).isNumber()) {
                    points.add(List.of(pt.get(0).asDouble(), pt.get(1).asDouble()));
                }
            }
            return points;
        } catch (RuntimeException expected) {
            return List.of();
        }
    }
}
