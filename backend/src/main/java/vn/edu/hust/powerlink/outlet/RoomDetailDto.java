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
        int capacitySeats,
        double layoutWidth,
        double layoutHeight,
        String noiseLevel,
        boolean hasNearWindow,
        @JsonProperty("isEstimated") boolean isEstimated
) {

    public RoomDetailDto(
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String buildingCode,
            int floorNumber,
            String roomProfile,
            int capacitySeats,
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
                false
        );
    }
}
