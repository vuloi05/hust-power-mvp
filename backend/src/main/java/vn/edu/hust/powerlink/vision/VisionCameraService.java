package vn.edu.hust.powerlink.vision;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;

@Service
public class VisionCameraService {

    private static final String FIELD_ROOM_CODE = "roomCode";
    private static final String FIELD_REASON = "reason";

    private final VisionRepository visionRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final EffectiveDeskAvailabilityCalculator calculator;
    private final VisionOverlayAssembler overlayAssembler;
    private final RoomVisionEventBroker eventBroker;
    private final CacheManager cacheManager;
    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;

    public VisionCameraService(
            VisionRepository visionRepository,
            DeskMutationRepository deskMutationRepository,
            EffectiveDeskAvailabilityCalculator calculator,
            VisionOverlayAssembler overlayAssembler,
            RoomVisionEventBroker eventBroker,
            CacheManager cacheManager,
            PowerlinkVisionProperties visionProperties,
            Clock clock
    ) {
        this.visionRepository = visionRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.calculator = calculator;
        this.overlayAssembler = overlayAssembler;
        this.eventBroker = eventBroker;
        this.cacheManager = cacheManager;
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Transactional(readOnly = true)
    public RoomCameraResponse getRoomCamera(String rawRoomCode) {
        VisionRepository.RoomCameraRow camera = requireEnabledRoomCamera(rawRoomCode);
        Instant now = Instant.now(clock);
        List<DeskMutationRepository.DeskWithHolderRow> desks =
                deskMutationRepository.findDesksWithHoldersByRoomId(camera.roomId());
        Map<Long, VisionRepository.VisionDeskRow> visionByDesk =
                visionRepository.findDeskStatesByRoomId(camera.roomId());
        List<VisionDeskOverlayDto> overlays = overlayAssembler.buildOverlays(camera, desks, visionByDesk, now);
        CameraHealthStatus effectiveHealth = calculator.computeEffectiveHealthStatus(camera.toRuntimeState(), now);

        return new RoomCameraResponse(
                camera.roomCode(),
                camera.cameraCode(),
                true,
                camera.sourceKind(),
                camera.sourceKind() == CameraSourceKind.DEMO,
                camera.enabled(),
                effectiveHealth,
                camera.blurEnforced(),
                resolveNotice(camera.sourceKind(), visionProperties.demoNoticeVi(), camera.noticeTextVi()),
                resolveNotice(camera.sourceKind(), visionProperties.demoNoticeEn(), camera.noticeTextEn()),
                resolveNotice(camera.sourceKind(), visionProperties.demoNoticeJa(), camera.noticeTextJa()),
                "/api/v1/rooms/" + camera.roomCode() + "/camera/stream",
                camera.loopEpochAt(),
                camera.loopDurationMs(),
                now,
                overlays
        );
    }

    private static String resolveNotice(
            CameraSourceKind sourceKind,
            String configuredOverride,
            String dbNotice
    ) {
        if (sourceKind == CameraSourceKind.DEMO && configuredOverride != null && !configuredOverride.isBlank()) {
            return configuredOverride;
        }
        return dbNotice;
    }

    @Transactional(readOnly = true)
    public VisionRepository.RoomCameraRow requireEnabledRoomCamera(String rawRoomCode) {
        InputGuards.rejectNullBytes(FIELD_ROOM_CODE, rawRoomCode);
        String normalizedCode = RoomCodeNormalizer.normalizeRoomCode(rawRoomCode);
        if (normalizedCode.isEmpty()) {
            throw new BadRequestException(
                    "Room code must not be blank.",
                    List.of(new FieldViolation(FIELD_ROOM_CODE, "must not be blank"))
            );
        }
        if (!visionProperties.enabled()) {
            throw new ResourceNotFoundException("Vision camera feature is disabled.");
        }
        return visionRepository.findCameraByRoomCode(normalizedCode)
                .orElseThrow(() -> new ResourceNotFoundException("No camera configured for room: " + normalizedCode));
    }

    @Transactional
    public VisionCameraToggleResponse toggleCamera(
            String rawRoomCode,
            VisionCameraToggleRequest request,
            String adminUsername
    ) {
        InputGuards.rejectNullBytes(FIELD_ROOM_CODE, rawRoomCode);
        InputGuards.rejectNullBytes(FIELD_REASON, request.reason());
        String normalizedCode = RoomCodeNormalizer.normalizeRoomCode(rawRoomCode);
        if (normalizedCode.isEmpty()) {
            throw new BadRequestException(
                    "Room code must not be blank.",
                    List.of(new FieldViolation(FIELD_ROOM_CODE, "must not be blank"))
            );
        }
        VisionRepository.RoomCameraRow camera = visionRepository.findCameraByRoomCode(normalizedCode)
                .orElseThrow(() -> new ResourceNotFoundException("No camera configured for room: " + normalizedCode));

        Instant now = Instant.now(clock);
        boolean nextEnabled = Boolean.TRUE.equals(request.enabled());
        CameraHealthStatus nextHealth;
        if (!nextEnabled) {
            nextHealth = CameraHealthStatus.DISABLED;
        } else if (camera.sourceKind() != CameraSourceKind.DEMO) {
            nextHealth = CameraHealthStatus.DEGRADED;
        } else if (camera.lastHeartbeatAt() != null
                && !calculator.isHeartbeatStale(camera.lastHeartbeatAt(), now)) {
            nextHealth = CameraHealthStatus.ONLINE;
        } else {
            nextHealth = CameraHealthStatus.OFFLINE;
        }

        visionRepository.updateCameraEnabled(camera.cameraId(), nextEnabled, nextHealth, adminUsername, now);
        visionRepository.insertAuditEvent(
                camera.cameraId(),
                camera.roomCode(),
                adminUsername,
                nextEnabled ? VisionAuditAction.ENABLE : VisionAuditAction.DISABLE,
                InputGuards.trimToNull(request.reason()),
                now
        );

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        PostCommitCacheEvictor.runAfterCommit(() -> {
            VisionRepository.RoomCameraRow latestCamera = visionRepository.findCameraByRoomCode(camera.roomCode())
                    .orElse(camera);
            VisionRepository.RoomCameraRow postToggleCamera = withToggleState(
                    latestCamera,
                    nextEnabled,
                    nextHealth,
                    adminUsername,
                    now
            );
            List<VisionDeskOverlayDto> overlays = overlayAssembler.buildOverlays(
                    postToggleCamera,
                    deskMutationRepository.findDesksWithHoldersByRoomId(postToggleCamera.roomId()),
                    visionRepository.findDeskStatesByRoomId(postToggleCamera.roomId()),
                    now
            );
            RoomVisionSsePayload payload = new RoomVisionSsePayload(
                    RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE,
                    postToggleCamera.roomCode(),
                    postToggleCamera.cameraCode(),
                    nextHealth,
                    nextEnabled,
                    now,
                    postToggleCamera.loopEpochAt(),
                    postToggleCamera.loopDurationMs(),
                    overlays
            );
            eventBroker.publishCameraStatusUpdate(postToggleCamera.roomCode(), payload);
        });

        return new VisionCameraToggleResponse(
                camera.roomCode(),
                camera.cameraCode(),
                nextEnabled,
                nextHealth,
                adminUsername,
                now
        );
    }

    private static VisionRepository.RoomCameraRow withToggleState(
            VisionRepository.RoomCameraRow row,
            boolean enabled,
            CameraHealthStatus healthStatus,
            String updatedBy,
            Instant updatedAt
    ) {
        return new VisionRepository.RoomCameraRow(
                row.cameraId(),
                row.roomId(),
                row.roomCode(),
                row.roomViewOnly(),
                row.cameraCode(),
                row.sourceKind(),
                enabled,
                row.blurEnforced(),
                row.noticeTextVi(),
                row.noticeTextEn(),
                row.noticeTextJa(),
                row.loopDurationMs(),
                row.loopEpochAt(),
                row.lastHeartbeatAt(),
                healthStatus,
                updatedBy,
                updatedAt
        );
    }
}
