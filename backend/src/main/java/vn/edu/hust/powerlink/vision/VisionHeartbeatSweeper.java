package vn.edu.hust.powerlink.vision;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;

@Component
public class VisionHeartbeatSweeper {

    private static final Logger log = LoggerFactory.getLogger(VisionHeartbeatSweeper.class);
    private static final long SWEEP_FIXED_DELAY_MS = 5000L;

    private final VisionRepository visionRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final VisionOverlayAssembler overlayAssembler;
    private final TransactionTemplate transactionTemplate;
    private final CacheManager cacheManager;
    private final RoomVisionEventBroker eventBroker;
    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;

    public VisionHeartbeatSweeper(
            VisionRepository visionRepository,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            RoomVisionEventBroker eventBroker,
            PowerlinkVisionProperties visionProperties,
            Clock clock
    ) {
        this(
                visionRepository,
                null,
                null,
                transactionTemplate,
                cacheManager,
                eventBroker,
                visionProperties,
                clock
        );
    }

    @Autowired
    public VisionHeartbeatSweeper(
            VisionRepository visionRepository,
            DeskMutationRepository deskMutationRepository,
            VisionOverlayAssembler overlayAssembler,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            RoomVisionEventBroker eventBroker,
            PowerlinkVisionProperties visionProperties,
            Clock clock
    ) {
        this.visionRepository = visionRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.overlayAssembler = overlayAssembler;
        this.transactionTemplate = transactionTemplate;
        this.cacheManager = cacheManager;
        this.eventBroker = eventBroker;
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Scheduled(fixedDelay = SWEEP_FIXED_DELAY_MS)
    public int sweepOnce() {
        Instant now = Instant.now(clock);
        Instant staleCutoff = now.minusSeconds(visionProperties.heartbeatStaleSeconds());
        List<VisionRepository.SweptCameraRow> swept = transactionTemplate.execute(
                _ -> visionRepository.sweepStaleCameras(staleCutoff, now)
        );
        if (swept == null || swept.isEmpty()) {
            return 0;
        }

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        PostCommitCacheEvictor.runAfterCommit(() -> publishSweptCameras(swept, now));
        log.debug("Transitioned {} stale vision cameras to OFFLINE/UNKNOWN.", swept.size());
        return swept.size();
    }

    private void publishSweptCameras(List<VisionRepository.SweptCameraRow> swept, Instant now) {
        for (VisionRepository.SweptCameraRow row : swept) {
            VisionRepository.RoomCameraRow refreshedCamera = visionRepository.findCameraByRoomCode(row.roomCode())
                    .orElse(null);
            // Skip if a concurrent heartbeat or admin toggle already transitioned the camera out of OFFLINE.
            if (refreshedCamera == null
                    || !refreshedCamera.enabled()
                    || refreshedCamera.healthStatus() != CameraHealthStatus.OFFLINE) {
                continue;
            }
            List<VisionDeskOverlayDto> overlays = overlayAssembler != null && deskMutationRepository != null
                    ? overlayAssembler.buildOverlays(
                            refreshedCamera,
                            deskMutationRepository.findDesksWithHoldersByRoomId(refreshedCamera.roomId()),
                            visionRepository.findDeskStatesByRoomId(refreshedCamera.roomId()),
                            now
                    )
                    : List.of();
            RoomVisionSsePayload payload = new RoomVisionSsePayload(
                    RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE,
                    refreshedCamera.roomCode(),
                    refreshedCamera.cameraCode(),
                    CameraHealthStatus.OFFLINE,
                    true,
                    now,
                    refreshedCamera.loopEpochAt(),
                    refreshedCamera.loopDurationMs(),
                    overlays
            );
            eventBroker.publishCameraStatusUpdate(refreshedCamera.roomCode(), payload);
        }
    }
}
