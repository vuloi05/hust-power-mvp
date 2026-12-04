package vn.edu.hust.powerlink.outlet;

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
        boolean hasNearWindow
) {
}
