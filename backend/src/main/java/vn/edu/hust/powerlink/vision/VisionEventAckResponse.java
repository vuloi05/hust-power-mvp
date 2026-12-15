package vn.edu.hust.powerlink.vision;

public record VisionEventAckResponse(
        boolean applied,
        boolean stale,
        String cameraCode,
        long eventSeq,
        int appliedCount,
        int staleCount
) {
}
