package vn.edu.hust.powerlink.topology;

public record RoomFilterRequest(
        String buildingCode,
        String shiftCode,
        Boolean onlyAvailable,
        Integer minFreePorts,
        OutletType outletType,
        String query
) {
}
