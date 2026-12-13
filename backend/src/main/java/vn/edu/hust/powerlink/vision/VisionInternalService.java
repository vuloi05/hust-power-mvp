package vn.edu.hust.powerlink.vision;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;

@Service
public class VisionInternalService {

    private final VisionRepository visionRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final VisionOverlayAssembler overlayAssembler;
    private final EffectiveDeskAvailabilityCalculator calculator;
    private final RoomVisionEventBroker eventBroker;
    private final CacheManager cacheManager;
    private final Clock clock;

    public VisionInternalService(
            VisionRepository visionRepository,
            DeskMutationRepository deskMutationRepository,
            VisionOverlayAssembler overlayAssembler,
            RoomVisionEventBroker eventBroker,
            CacheManager cacheManager,
            Clock clock
    ) {
        this(
                visionRepository,
                deskMutationRepository,
                overlayAssembler,
                new EffectiveDeskAvailabilityCalculator(
                        new PowerlinkVisionProperties(),
                        clock != null ? clock : Clock.systemUTC()
                ),
                eventBroker,
                cacheManager,
                clock
        );
    }

    @Autowired
    public VisionInternalService(
            VisionRepository visionRepository,
            DeskMutationRepository deskMutationRepository,
            VisionOverlayAssembler overlayAssembler,
            EffectiveDeskAvailabilityCalculator calculator,
            RoomVisionEventBroker eventBroker,
            CacheManager cacheManager,
            Clock clock
    ) {
        this.visionRepository = visionRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.overlayAssembler = overlayAssembler;
        this.calculator = calculator != null
                ? calculator
                : new EffectiveDeskAvailabilityCalculator(
                        new PowerlinkVisionProperties(),
                        clock != null ? clock : Clock.systemUTC()
                );
        this.eventBroker = eventBroker;
        this.cacheManager = cacheManager;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Transactional
    public VisionEventAckResponse ingestEvents(VisionEventsRequest request) {
        InputGuards.rejectNullBytes("cameraCode", request.cameraCode());
        String cameraCode = request.cameraCode().trim();
        VisionRepository.RoomCameraRow camera = visionRepository.findCameraByCode(cameraCode)
                .orElseThrow(() -> new ResourceNotFoundException("Camera not found: " + cameraCode));

        Instant now = Instant.now(clock);
        Map<String, Long> deskIdsByCode = visionRepository.findDeskIdByCodeForRoom(camera.roomId());
        boolean failClosedNonDemo = camera.sourceKind() != CameraSourceKind.DEMO;

        int appliedCount = 0;
        int staleCount = 0;
        for (VisionEventsRequest.DeskVisionItem item : request.items()) {
            InputGuards.rejectNullBytes("deskCode", item.deskCode());
            String deskCode = item.deskCode().trim();
            Long deskId = deskIdsByCode.get(deskCode);
            if (deskId == null) {
                throw new BadRequestException(
                        "Unknown deskCode for camera " + cameraCode + ": " + deskCode,
                        List.of(new FieldViolation("deskCode", "unknown desk for room " + camera.roomCode()))
                );
            }
            validatePolygon(item.polygon());

            VisionDeskStatus effectiveIngestStatus = failClosedNonDemo
                    ? VisionDeskStatus.UNKNOWN
                    : item.visionStatus();
            Double effectiveConfidence = failClosedNonDemo ? null : item.confidence();
            boolean monitored = effectiveIngestStatus != VisionDeskStatus.UNMONITORED;
            String polygonJson = item.polygon().isEmpty()
                    ? null
                    : overlayAssembler.serializePolygon(item.polygon());

            int updatedRows = visionRepository.upsertDeskVisionState(
                    deskId,
                    camera.cameraId(),
                    monitored,
                    effectiveIngestStatus,
                    effectiveConfidence,
                    polygonJson,
                    request.eventSeq(),
                    request.observedAt(),
                    now
            );
            if (updatedRows > 0) {
                appliedCount++;
            } else {
                staleCount++;
            }
        }

        if (request.items().isEmpty()
                && camera.lastHeartbeatAt() != null
                && request.observedAt().isBefore(camera.lastHeartbeatAt())) {
            return new VisionEventAckResponse(false, true, cameraCode, request.eventSeq(), 0, 1);
        }

        if (appliedCount == 0 && staleCount > 0) {
            return new VisionEventAckResponse(false, true, cameraCode, request.eventSeq(), 0, staleCount);
        }

        CameraHealthStatus targetHealth = failClosedNonDemo
                ? CameraHealthStatus.DEGRADED
                : CameraHealthStatus.ONLINE;
        visionRepository.updateCameraFromEvent(
                camera.cameraId(),
                targetHealth,
                request.observedAt(),
                request.loopEpochAt(),
                request.loopDurationMs(),
                now
        );

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        publishAfterCommit(camera.roomCode(), true, now);
        return new VisionEventAckResponse(
                true,
                false,
                cameraCode,
                request.eventSeq(),
                appliedCount,
                staleCount
        );
    }

    @Transactional
    public VisionHeartbeatAckResponse recordHeartbeat(VisionHeartbeatRequest request) {
        InputGuards.rejectNullBytes("cameraCode", request.cameraCode());
        String cameraCode = request.cameraCode().trim();
        VisionRepository.RoomCameraRow camera = visionRepository.findCameraByCode(cameraCode)
                .orElseThrow(() -> new ResourceNotFoundException("Camera not found: " + cameraCode));

        Instant now = Instant.now(clock);
        CameraHealthStatus targetHealth;
        if (!camera.enabled()) {
            targetHealth = CameraHealthStatus.DISABLED;
        } else if (camera.sourceKind() != CameraSourceKind.DEMO
                || request.sourceKind() != CameraSourceKind.DEMO) {
            targetHealth = CameraHealthStatus.DEGRADED;
        } else {
            targetHealth = CameraHealthStatus.ONLINE;
        }

        int updated = visionRepository.updateCameraHeartbeat(
                camera.cameraId(),
                targetHealth,
                request.observedAt(),
                request.loopEpochAt(),
                request.loopDurationMs(),
                now
        );
        if (updated == 0) {
            return new VisionHeartbeatAckResponse(false, true, cameraCode, camera.healthStatus());
        }

        boolean healthChanged = camera.healthStatus() != targetHealth;
        boolean wasStale = calculator.isHeartbeatStale(camera.lastHeartbeatAt(), now);
        boolean loopEpochChanged = request.loopEpochAt() != null
                && !request.loopEpochAt().equals(camera.loopEpochAt());
        if (healthChanged || wasStale || loopEpochChanged) {
            PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
            publishAfterCommit(camera.roomCode(), false, now);
        }
        return new VisionHeartbeatAckResponse(true, false, cameraCode, targetHealth);
    }

    private void publishAfterCommit(String roomCode, boolean deskUpdate, Instant now) {
        PostCommitCacheEvictor.runAfterCommit(() -> {
            VisionRepository.RoomCameraRow refreshedCamera = visionRepository.findCameraByRoomCode(roomCode)
                    .orElse(null);
            if (refreshedCamera == null) {
                return;
            }
            List<VisionDeskOverlayDto> overlays = overlayAssembler.buildOverlays(
                    refreshedCamera,
                    deskMutationRepository.findDesksWithHoldersByRoomId(refreshedCamera.roomId()),
                    visionRepository.findDeskStatesByRoomId(refreshedCamera.roomId()),
                    now
            );
            RoomVisionSsePayload payload = new RoomVisionSsePayload(
                    deskUpdate
                            ? RoomVisionEventBroker.EVENT_VISION_DESK_UPDATE
                            : RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE,
                    refreshedCamera.roomCode(),
                    refreshedCamera.cameraCode(),
                    refreshedCamera.healthStatus(),
                    refreshedCamera.enabled(),
                    now,
                    refreshedCamera.loopEpochAt(),
                    refreshedCamera.loopDurationMs(),
                    overlays
            );
            if (deskUpdate) {
                eventBroker.publishDeskUpdate(refreshedCamera.roomCode(), payload);
            } else {
                eventBroker.publishCameraStatusUpdate(refreshedCamera.roomCode(), payload);
            }
        });
    }

    private static void validatePolygon(List<List<Double>> polygon) {
        if (polygon == null) {
            return;
        }
        for (List<Double> point : polygon) {
            if (point == null || point.size() != 2
                    || point.get(0) == null || point.get(1) == null
                    || !Double.isFinite(point.get(0)) || !Double.isFinite(point.get(1))) {
                throw new BadRequestException(
                        "Invalid polygon coordinates.",
                        List.of(new FieldViolation("polygon", "each vertex must contain two finite numbers"))
                );
            }
        }
    }
}
