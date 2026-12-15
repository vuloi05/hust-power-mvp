package vn.edu.hust.powerlink.vision;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;

public record VisionEventsRequest(
        @NotBlank @Size(max = 32) String cameraCode,
        @Min(1) long eventSeq,
        @NotNull Instant observedAt,
        Instant loopEpochAt,
        @Positive Long loopDurationMs,
        @NotNull List<@Valid DeskVisionItem> items
) {
    public VisionEventsRequest {
        items = items == null ? List.of() : List.copyOf(items);
    }

    public record DeskVisionItem(
            @NotBlank @Size(max = 32) String deskCode,
            @NotNull VisionDeskStatus visionStatus,
            @DecimalMin("0.0") @DecimalMax("1.0") Double confidence,
            List<List<Double>> polygon
    ) {
        public DeskVisionItem {
            polygon = polygon == null
                    ? List.of()
                    : List.copyOf(
                            polygon.stream()
                                    .map(pt -> pt == null ? List.<Double>of() : List.copyOf(pt))
                                    .toList()
                    );
        }

        @Override
        public List<List<Double>> polygon() {
            return List.copyOf(polygon);
        }
    }
}
