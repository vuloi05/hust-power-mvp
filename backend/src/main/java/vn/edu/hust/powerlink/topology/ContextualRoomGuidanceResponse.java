package vn.edu.hust.powerlink.topology;

public record ContextualRoomGuidanceResponse(
        String queriedCode,
        String buildingCode,
        String nearestActiveBuildingCode,
        double distanceMeters,
        int walkMinutes,
        String messageVi,
        String messageEn,
        String messageJa,
        String requestedQuery,
        String normalizedCode,
        String landmarkBuildingCode,
        String landmarkNameVi,
        String landmarkNameEn,
        String landmarkNameJa,
        String guidanceVi,
        String guidanceEn,
        String guidanceJa
) {
}
