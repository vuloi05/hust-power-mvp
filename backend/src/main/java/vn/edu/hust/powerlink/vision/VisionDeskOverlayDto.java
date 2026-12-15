package vn.edu.hust.powerlink.vision;

import java.time.Instant;
import java.util.List;
import vn.edu.hust.powerlink.outlet.DeskStatus;

public record VisionDeskOverlayDto(
        long deskId,
        String deskCode,
        boolean monitored,
        VisionDeskStatus visionStatus,
        DeskStatus effectiveStatus,
        DeskAvailabilityProvenance provenance,
        Double confidence,
        Instant observedAt,
        String advisoryFlag,
        List<List<Double>> polygon
) {
    public VisionDeskOverlayDto {
        polygon = polygon == null
                ? List.of()
                : List.copyOf(
                        polygon.stream()
                                .map(point -> point == null ? List.<Double>of() : List.copyOf(point))
                                .toList()
                );
    }

    @Override
    public List<List<Double>> polygon() {
        return List.copyOf(polygon);
    }
}
