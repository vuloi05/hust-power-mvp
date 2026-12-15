package vn.edu.hust.powerlink.vision;

public record VisionHeartbeatAckResponse(
        boolean applied,
        boolean stale,
        String cameraCode,
        CameraHealthStatus healthStatus
) {
}
