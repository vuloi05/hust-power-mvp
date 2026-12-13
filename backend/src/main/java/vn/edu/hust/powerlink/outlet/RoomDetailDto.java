package vn.edu.hust.powerlink.outlet;

import com.fasterxml.jackson.annotation.JsonProperty;

public record RoomDetailDto(
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String buildingCode,
        int floorNumber,
        String roomProfile,
        Integer capacitySeats,
        double layoutWidth,
        double layoutHeight,
        String noiseLevel,
        boolean hasNearWindow,
        @JsonProperty("isEstimated") boolean isEstimated,
        boolean viewOnly,
        String sourceRef,
        boolean hasCamera
) {

    public RoomDetailDto(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
            double layoutWidth,
            double layoutHeight,
            String noiseLevel,
            boolean hasNearWindow
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                false,
                false,
                null,
                false
        );
    }

    public RoomDetailDto(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
            double layoutWidth,
            double layoutHeight,
            String noiseLevel,
            boolean hasNearWindow,
            boolean isEstimated
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                isEstimated,
                false,
                null,
                false
        );
    }

    public RoomDetailDto(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            Integer capacitySeats,
            double layoutWidth,
            double layoutHeight,
            String noiseLevel,
            boolean hasNearWindow,
            boolean isEstimated,
            boolean viewOnly,
            String sourceRef
    ) {
        this(
                code,
                nameVi,
                nameEn,
                nameJa,
                buildingCode,
                floorNumber,
                roomProfile,
                capacitySeats,
                layoutWidth,
                layoutHeight,
                noiseLevel,
                hasNearWindow,
                isEstimated,
                viewOnly,
                sourceRef,
                false
        );
    }
}
