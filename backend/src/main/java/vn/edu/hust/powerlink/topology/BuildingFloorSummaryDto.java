package vn.edu.hust.powerlink.topology;

public record BuildingFloorSummaryDto(
        int floorNumber,
        String functionCode,
        String labelVi,
        String labelEn,
        String labelJa,
        boolean hasVerifiedRooms,
        String verificationNoteVi,
        String verificationNoteEn,
        String verificationNoteJa
) {
}
