package vn.edu.hust.powerlink.vision;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.outlet.DeskStatus;
import vn.edu.hust.powerlink.outlet.DeskZone;

class VisionCameraServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-12T06:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Test
    void appliesPerLanguageDemoNoticeOverridesWhenSourceKindIsDemoAndFallsBackWhenBlank() {
        PowerlinkVisionProperties props = new PowerlinkVisionProperties(
                true,
                "secret",
                "http://vision-service:8002",
                15L,
                120L,
                60,
                3,
                300,
                "  Video minh họa tùy chỉnh theo cấu hình.  ",
                "   ",
                "カスタムデモ映像の注意書き。"
        );
        VisionCameraService service = createService(props, demoCameraRow(CameraSourceKind.DEMO));

        RoomCameraResponse response = service.getRoomCamera("D4-201");

        assertThat(response.isDemo()).isTrue();
        assertThat(response.noticeTextVi()).isEqualTo("Video minh họa tùy chỉnh theo cấu hình.");
        assertThat(response.noticeTextEn()).isEqualTo("DB notice EN");
        assertThat(response.noticeTextJa()).isEqualTo("カスタムデモ映像の注意書き。");
    }

    @Test
    void fallsBackToDatabaseNoticesWhenDemoNoticeOverridesAreNullOrBlank() {
        PowerlinkVisionProperties props = new PowerlinkVisionProperties(
                true,
                "secret",
                "http://vision-service:8002",
                15L,
                120L,
                60,
                3,
                300,
                null,
                "",
                "   "
        );
        VisionCameraService service = createService(props, demoCameraRow(CameraSourceKind.DEMO));

        RoomCameraResponse response = service.getRoomCamera("D4-201");

        assertThat(response.noticeTextVi()).isEqualTo("DB notice VI");
        assertThat(response.noticeTextEn()).isEqualTo("DB notice EN");
        assertThat(response.noticeTextJa()).isEqualTo("DB notice JA");
    }

    @Test
    void doesNotApplyDemoNoticeOverridesWhenSourceKindIsAuthorizedCamera() {
        PowerlinkVisionProperties props = new PowerlinkVisionProperties(
                true,
                "secret",
                "http://vision-service:8002",
                15L,
                120L,
                60,
                3,
                300,
                "Override VI should not apply",
                "Override EN should not apply",
                "Override JA should not apply"
        );
        VisionCameraService service = createService(props, demoCameraRow(CameraSourceKind.AUTHORIZED_CAMERA));

        RoomCameraResponse response = service.getRoomCamera("D4-201");

        assertThat(response.isDemo()).isFalse();
        assertThat(response.sourceKind()).isEqualTo(CameraSourceKind.AUTHORIZED_CAMERA);
        assertThat(response.noticeTextVi()).isEqualTo("DB notice VI");
        assertThat(response.noticeTextEn()).isEqualTo("DB notice EN");
        assertThat(response.noticeTextJa()).isEqualTo("DB notice JA");
    }

    @Test
    void overlayAssemblerClearsConfidenceWhenCameraOfflineOrDisabled() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);

        VisionRepository.RoomCameraRow offlineCamera = cameraRowWithState(
                CameraSourceKind.DEMO,
                true,
                CameraHealthStatus.OFFLINE,
                NOW.minusSeconds(30L),
                NOW.minusSeconds(10L)
        );
        List<DeskMutationRepository.DeskWithHolderRow> desks = sampleDesks();
        Map<Long, VisionRepository.VisionDeskRow> visionStates = sampleVisionStates();

        List<VisionDeskOverlayDto> overlays = assembler.buildOverlays(offlineCamera, desks, visionStates, NOW);

        assertThat(overlays).hasSize(2);
        VisionDeskOverlayDto monitoredOverlay = overlays.stream()
                .filter(item -> "A1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        VisionDeskOverlayDto unmonitoredOverlay = overlays.stream()
                .filter(item -> "B1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();

        assertThat(monitoredOverlay.visionStatus()).isEqualTo(VisionDeskStatus.UNKNOWN);
        assertThat(monitoredOverlay.confidence()).isNull();
        assertThat(monitoredOverlay.observedAt()).isNull();
        assertThat(monitoredOverlay.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(monitoredOverlay.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);

        assertThat(unmonitoredOverlay.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(unmonitoredOverlay.confidence()).isNull();
        assertThat(unmonitoredOverlay.observedAt()).isNull();
    }

    @Test
    void toggleCameraDisablePublishesUnknownOverlaysWithNullConfidenceAndEvictsCaches() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        VisionRepository.RoomCameraRow onlineCamera = demoCameraRow(CameraSourceKind.DEMO);
        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(onlineCamera));
        when(deskRepository.findDesksWithHoldersByRoomId(onlineCamera.roomId())).thenReturn(sampleDesks());
        when(visionRepository.findDeskStatesByRoomId(onlineCamera.roomId())).thenReturn(sampleVisionStates());

        VisionCameraService service = new VisionCameraService(
                visionRepository,
                deskRepository,
                calculator,
                assembler,
                eventBroker,
                cacheManager,
                props,
                FIXED_CLOCK
        );

        VisionCameraToggleResponse response = service.toggleCamera(
                "D4-201",
                new VisionCameraToggleRequest(false, "Exam privacy window"),
                "admin_hust"
        );

        assertThat(response.enabled()).isFalse();
        assertThat(response.healthStatus()).isEqualTo(CameraHealthStatus.DISABLED);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();

        ArgumentCaptor<RoomVisionSsePayload> payloadCaptor = ArgumentCaptor.forClass(RoomVisionSsePayload.class);
        verify(eventBroker).publishCameraStatusUpdate(eq("D4-201"), payloadCaptor.capture());
        RoomVisionSsePayload payload = payloadCaptor.getValue();
        assertThat(payload.healthStatus()).isEqualTo(CameraHealthStatus.DISABLED);
        assertThat(payload.enabled()).isFalse();
        assertThat(payload.overlays()).hasSize(2);

        VisionDeskOverlayDto a1 = payload.overlays().stream()
                .filter(item -> "A1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        VisionDeskOverlayDto b1 = payload.overlays().stream()
                .filter(item -> "B1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        assertThat(a1.visionStatus()).isEqualTo(VisionDeskStatus.UNKNOWN);
        assertThat(a1.confidence()).isNull();
        assertThat(a1.observedAt()).isNull();
        assertThat(a1.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(a1.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);
        assertThat(b1.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(b1.confidence()).isNull();
    }

    @Test
    void toggleCameraEnableWhenFreshPublishesLiveOverlaysAndEvictsCaches() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        VisionRepository.RoomCameraRow disabledWithFreshHb = cameraRowWithState(
                CameraSourceKind.DEMO,
                false,
                CameraHealthStatus.DISABLED,
                NOW.minusSeconds(2L),
                NOW.minusSeconds(10L)
        );
        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(disabledWithFreshHb));
        when(deskRepository.findDesksWithHoldersByRoomId(disabledWithFreshHb.roomId())).thenReturn(sampleDesks());
        when(visionRepository.findDeskStatesByRoomId(disabledWithFreshHb.roomId())).thenReturn(sampleVisionStates());

        VisionCameraService service = new VisionCameraService(
                visionRepository,
                deskRepository,
                calculator,
                assembler,
                eventBroker,
                cacheManager,
                props,
                FIXED_CLOCK
        );

        VisionCameraToggleResponse response = service.toggleCamera(
                "D4-201",
                new VisionCameraToggleRequest(true, "Restore camera"),
                "admin_hust"
        );

        assertThat(response.enabled()).isTrue();
        assertThat(response.healthStatus()).isEqualTo(CameraHealthStatus.ONLINE);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();

        ArgumentCaptor<RoomVisionSsePayload> payloadCaptor = ArgumentCaptor.forClass(RoomVisionSsePayload.class);
        verify(eventBroker).publishCameraStatusUpdate(eq("D4-201"), payloadCaptor.capture());
        RoomVisionSsePayload payload = payloadCaptor.getValue();
        assertThat(payload.healthStatus()).isEqualTo(CameraHealthStatus.ONLINE);
        assertThat(payload.enabled()).isTrue();
        assertThat(payload.overlays()).hasSize(2);
        VisionDeskOverlayDto a1 = payload.overlays().stream()
                .filter(item -> "A1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        assertThat(a1.visionStatus()).isEqualTo(VisionDeskStatus.OCCUPIED);
        assertThat(a1.provenance()).isEqualTo(DeskAvailabilityProvenance.CAMERA);
    }

    @Test
    void recordHeartbeatEmitsOverlaysAndEvictsCachesOnRecoveryAndStaleRefresh() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        VisionRepository.RoomCameraRow staleOnlineCamera = cameraRowWithState(
                CameraSourceKind.DEMO,
                true,
                CameraHealthStatus.ONLINE,
                NOW.minusSeconds(25L),
                NOW.minusSeconds(40L)
        );
        VisionRepository.RoomCameraRow recoveredCamera = cameraRowWithState(
                CameraSourceKind.DEMO,
                true,
                CameraHealthStatus.ONLINE,
                NOW,
                NOW
        );
        when(visionRepository.findCameraByCode("CAM-D4-201")).thenReturn(Optional.of(staleOnlineCamera));
        when(visionRepository.updateCameraHeartbeat(
                staleOnlineCamera.cameraId(),
                CameraHealthStatus.ONLINE,
                NOW,
                NOW,
                85006L,
                NOW
        )).thenReturn(1);
        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(recoveredCamera));
        when(deskRepository.findDesksWithHoldersByRoomId(recoveredCamera.roomId())).thenReturn(sampleDesks());
        when(visionRepository.findDeskStatesByRoomId(recoveredCamera.roomId())).thenReturn(sampleVisionStates());

        VisionInternalService internalService = new VisionInternalService(
                visionRepository,
                deskRepository,
                assembler,
                eventBroker,
                cacheManager,
                FIXED_CLOCK
        );

        VisionHeartbeatAckResponse ack = internalService.recordHeartbeat(new VisionHeartbeatRequest(
                "CAM-D4-201",
                CameraSourceKind.DEMO,
                false,
                NOW,
                NOW,
                85006L
        ));

        assertThat(ack.applied()).isTrue();
        assertThat(ack.healthStatus()).isEqualTo(CameraHealthStatus.ONLINE);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();

        ArgumentCaptor<RoomVisionSsePayload> payloadCaptor = ArgumentCaptor.forClass(RoomVisionSsePayload.class);
        verify(eventBroker).publishCameraStatusUpdate(eq("D4-201"), payloadCaptor.capture());
        assertThat(payloadCaptor.getValue().overlays()).hasSize(2);
    }

    @Test
    void sweepOncePublishesUnknownOverlaysAndEvictsCachesWhenCameraTransitionsToOffline() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        TransactionTemplate transactionTemplate = new TransactionTemplate(txManager);

        Instant staleCutoff = NOW.minusSeconds(props.heartbeatStaleSeconds());
        VisionRepository.SweptCameraRow sweptRow = new VisionRepository.SweptCameraRow(
                10L,
                "D4-201",
                "CAM-D4-201",
                NOW.minusSeconds(30L),
                85006L
        );
        VisionRepository.RoomCameraRow offlineCamera = cameraRowWithState(
                CameraSourceKind.DEMO,
                true,
                CameraHealthStatus.OFFLINE,
                NOW.minusSeconds(30L),
                NOW.minusSeconds(30L)
        );
        when(visionRepository.sweepStaleCameras(staleCutoff, NOW)).thenReturn(List.of(sweptRow));
        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(offlineCamera));
        when(deskRepository.findDesksWithHoldersByRoomId(offlineCamera.roomId())).thenReturn(sampleDesks());
        when(visionRepository.findDeskStatesByRoomId(offlineCamera.roomId())).thenReturn(sampleVisionStates());

        VisionHeartbeatSweeper sweeper = new VisionHeartbeatSweeper(
                visionRepository,
                deskRepository,
                assembler,
                transactionTemplate,
                cacheManager,
                eventBroker,
                props,
                FIXED_CLOCK
        );

        int sweptCount = sweeper.sweepOnce();

        assertThat(sweptCount).isEqualTo(1);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();

        ArgumentCaptor<RoomVisionSsePayload> payloadCaptor = ArgumentCaptor.forClass(RoomVisionSsePayload.class);
        verify(eventBroker).publishCameraStatusUpdate(eq("D4-201"), payloadCaptor.capture());
        RoomVisionSsePayload payload = payloadCaptor.getValue();
        assertThat(payload.eventType()).isEqualTo(RoomVisionEventBroker.EVENT_CAMERA_STATUS_UPDATE);
        assertThat(payload.healthStatus()).isEqualTo(CameraHealthStatus.OFFLINE);
        assertThat(payload.enabled()).isTrue();
        assertThat(payload.overlays()).hasSize(2);

        VisionDeskOverlayDto monitoredDesk = payload.overlays().stream()
                .filter(item -> "A1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        VisionDeskOverlayDto unmonitoredDesk = payload.overlays().stream()
                .filter(item -> "B1".equals(item.deskCode()))
                .findFirst()
                .orElseThrow();
        assertThat(monitoredDesk.visionStatus()).isEqualTo(VisionDeskStatus.UNKNOWN);
        assertThat(monitoredDesk.confidence()).isNull();
        assertThat(monitoredDesk.observedAt()).isNull();
        assertThat(monitoredDesk.advisoryFlag()).isNull();
        assertThat(monitoredDesk.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(monitoredDesk.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);

        assertThat(unmonitoredDesk.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(unmonitoredDesk.confidence()).isNull();
        assertThat(unmonitoredDesk.observedAt()).isNull();
        assertThat(unmonitoredDesk.advisoryFlag()).isNull();
    }

    @Test
    void sweepOnceSkipsOfflinePublishWhenConcurrentHeartbeatRecoveredCameraToOnline() {
        PowerlinkVisionProperties props = defaultVisionProperties();
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler assembler = new VisionOverlayAssembler(calculator);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any())).thenReturn(mock(TransactionStatus.class));
        TransactionTemplate transactionTemplate = new TransactionTemplate(txManager);

        Instant staleCutoff = NOW.minusSeconds(props.heartbeatStaleSeconds());
        VisionRepository.SweptCameraRow sweptRow = new VisionRepository.SweptCameraRow(
                10L,
                "D4-201",
                "CAM-D4-201",
                NOW.minusSeconds(30L),
                85006L
        );
        VisionRepository.RoomCameraRow recoveredOnlineCamera = cameraRowWithState(
                CameraSourceKind.DEMO,
                true,
                CameraHealthStatus.ONLINE,
                NOW,
                NOW
        );
        when(visionRepository.sweepStaleCameras(staleCutoff, NOW)).thenReturn(List.of(sweptRow));
        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(recoveredOnlineCamera));

        VisionHeartbeatSweeper sweeper = new VisionHeartbeatSweeper(
                visionRepository,
                deskRepository,
                assembler,
                transactionTemplate,
                cacheManager,
                eventBroker,
                props,
                FIXED_CLOCK
        );

        int sweptCount = sweeper.sweepOnce();

        assertThat(sweptCount).isEqualTo(1);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();
        verify(eventBroker, never()).publishCameraStatusUpdate(anyString(), any(RoomVisionSsePayload.class));
    }

    private static PowerlinkVisionProperties defaultVisionProperties() {
        return new PowerlinkVisionProperties(
                true,
                "secret",
                "http://vision-service:8002",
                15L,
                120L,
                60,
                3,
                300,
                null,
                null,
                null
        );
    }

    private static List<DeskMutationRepository.DeskWithHolderRow> sampleDesks() {
        DeskMutationRepository.DeskRow a1 = new DeskMutationRepository.DeskRow(
                201L,
                201L,
                "A1",
                1.0,
                1.0,
                0.0,
                DeskZone.WALL_OUTLET,
                true,
                DeskStatus.AVAILABLE,
                2,
                2,
                false,
                NOW.minusSeconds(60L)
        );
        DeskMutationRepository.DeskRow b1 = new DeskMutationRepository.DeskRow(
                202L,
                201L,
                "B1",
                2.0,
                1.0,
                0.0,
                DeskZone.WALL_OUTLET,
                true,
                DeskStatus.AVAILABLE,
                2,
                2,
                false,
                NOW.minusSeconds(60L)
        );
        return List.of(
                new DeskMutationRepository.DeskWithHolderRow(a1, null, null),
                new DeskMutationRepository.DeskWithHolderRow(b1, null, null)
        );
    }

    private static Map<Long, VisionRepository.VisionDeskRow> sampleVisionStates() {
        return Map.of(
                201L,
                new VisionRepository.VisionDeskRow(
                        201L,
                        10L,
                        true,
                        VisionDeskStatus.OCCUPIED,
                        0.91,
                        "[[0.1,0.2],[0.4,0.2],[0.4,0.6]]",
                        10L,
                        NOW.minusSeconds(5L),
                        null,
                        null,
                        NOW.minusSeconds(5L)
                )
        );
    }

    private static VisionRepository.RoomCameraRow cameraRowWithState(
            CameraSourceKind sourceKind,
            boolean enabled,
            CameraHealthStatus healthStatus,
            Instant lastHeartbeatAt,
            Instant loopEpochAt
    ) {
        return new VisionRepository.RoomCameraRow(
                10L,
                201L,
                "D4-201",
                false,
                "CAM-D4-201",
                sourceKind,
                enabled,
                true,
                "DB notice VI",
                "DB notice EN",
                "DB notice JA",
                85006L,
                loopEpochAt,
                lastHeartbeatAt,
                healthStatus,
                "system_seed",
                NOW
        );
    }

    private static VisionCameraService createService(
            PowerlinkVisionProperties props,
            VisionRepository.RoomCameraRow cameraRow
    ) {
        VisionRepository visionRepository = mock(VisionRepository.class);
        DeskMutationRepository deskRepository = mock(DeskMutationRepository.class);
        EffectiveDeskAvailabilityCalculator calculator = new EffectiveDeskAvailabilityCalculator(props, FIXED_CLOCK);
        VisionOverlayAssembler overlayAssembler = mock(VisionOverlayAssembler.class);
        RoomVisionEventBroker eventBroker = mock(RoomVisionEventBroker.class);
        CacheManager cacheManager = mock(CacheManager.class);

        when(visionRepository.findCameraByRoomCode("D4-201")).thenReturn(Optional.of(cameraRow));
        when(deskRepository.findDesksWithHoldersByRoomId(cameraRow.roomId())).thenReturn(List.of());
        when(visionRepository.findDeskStatesByRoomId(cameraRow.roomId())).thenReturn(Map.of());
        when(overlayAssembler.buildOverlays(cameraRow, List.of(), Map.of(), NOW)).thenReturn(List.of());

        return new VisionCameraService(
                visionRepository,
                deskRepository,
                calculator,
                overlayAssembler,
                eventBroker,
                cacheManager,
                props,
                FIXED_CLOCK
        );
    }

    private static VisionRepository.RoomCameraRow demoCameraRow(CameraSourceKind sourceKind) {
        return new VisionRepository.RoomCameraRow(
                10L,
                201L,
                "D4-201",
                false,
                "CAM-D4-201",
                sourceKind,
                true,
                true,
                "DB notice VI",
                "DB notice EN",
                "DB notice JA",
                85006L,
                NOW.minusSeconds(10L),
                NOW.minusSeconds(2L),
                CameraHealthStatus.ONLINE,
                "system_seed",
                NOW
        );
    }
}
