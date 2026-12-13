package vn.edu.hust.powerlink.outlet;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.util.CampusDistanceCalculator;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.topology.BuildingEntity;
import vn.edu.hust.powerlink.topology.BuildingFloorSummaryDto;
import vn.edu.hust.powerlink.topology.BuildingTopologyService;
import vn.edu.hust.powerlink.topology.ContextualRoomGuidanceResponse;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.topology.RoomQueryService;
import vn.edu.hust.powerlink.topology.RoomSummaryCacheReader;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;
import vn.edu.hust.powerlink.topology.ShiftResolution;
import vn.edu.hust.powerlink.topology.ShiftService;
import vn.edu.hust.powerlink.vision.EffectiveDeskAvailabilityCalculator;
import vn.edu.hust.powerlink.vision.VisionRepository;

@Service
@Transactional(readOnly = true)
public class RoomMapService {

    private static final int MAX_NEARBY_ROOMS = 5;
    private static final int MASK_PREFIX_LENGTH = 4;

    private final DeskMutationRepository deskMutationRepository;
    private final ShiftService shiftService;
    private final RoomQueryService roomQueryService;
    private final RoomMapCacheReader roomMapCacheReader;
    private final BuildingTopologyService buildingTopologyService;
    private final RoomSummaryCacheReader roomSummaryCacheReader;
    private final VisionRepository visionRepository;
    private final EffectiveDeskAvailabilityCalculator availabilityCalculator;
    private final PowerlinkVisionProperties visionProperties;

    public RoomMapService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            RoomQueryService roomQueryService,
            RoomMapCacheReader roomMapCacheReader,
            BuildingTopologyService buildingTopologyService
    ) {
        this(
                deskMutationRepository,
                shiftService,
                roomQueryService,
                roomMapCacheReader,
                buildingTopologyService,
                null
        );
    }

    public RoomMapService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            RoomQueryService roomQueryService,
            RoomMapCacheReader roomMapCacheReader,
            BuildingTopologyService buildingTopologyService,
            RoomSummaryCacheReader roomSummaryCacheReader
    ) {
        this(
                deskMutationRepository,
                shiftService,
                roomQueryService,
                roomMapCacheReader,
                buildingTopologyService,
                roomSummaryCacheReader,
                null,
                new EffectiveDeskAvailabilityCalculator(),
                new PowerlinkVisionProperties()
        );
    }

    @Autowired
    public RoomMapService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            RoomQueryService roomQueryService,
            RoomMapCacheReader roomMapCacheReader,
            BuildingTopologyService buildingTopologyService,
            RoomSummaryCacheReader roomSummaryCacheReader,
            VisionRepository visionRepository,
            EffectiveDeskAvailabilityCalculator availabilityCalculator,
            PowerlinkVisionProperties visionProperties
    ) {
        this.deskMutationRepository = deskMutationRepository;
        this.shiftService = shiftService;
        this.roomQueryService = roomQueryService;
        this.roomMapCacheReader = roomMapCacheReader;
        this.buildingTopologyService = buildingTopologyService;
        this.roomSummaryCacheReader = roomSummaryCacheReader;
        this.visionRepository = visionRepository;
        this.availabilityCalculator = availabilityCalculator != null
                ? availabilityCalculator
                : new EffectiveDeskAvailabilityCalculator();
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
    }

    public RoomMapDetailResponse getRoomMap(String rawRoomCode, String requestedShiftCode) {
        InputGuards.rejectNullBytes("roomCode", rawRoomCode);
        InputGuards.rejectNullBytes("shiftCode", requestedShiftCode);
        String normalizedCode = RoomCodeNormalizer.normalizeRoomCode(rawRoomCode);
        if (normalizedCode.isEmpty()) {
            throw new BadRequestException(
                    "Room code must not be blank.",
                    List.of(new FieldViolation("roomCode", "must not be blank"))
            );
        }

        ShiftResolution shiftResolution = shiftService.resolveTargetShift(requestedShiftCode);

        DeskMutationRepository.RoomContext roomContext = roomMapCacheReader
                .findRoomContextCached(normalizedCode)
                .orElseThrow(() -> buildNotFoundException(normalizedCode));

        boolean viewOnly = roomContext.detail().viewOnly();
        if (viewOnly) {
            ContextualRoomGuidanceResponse guidance = roomQueryService
                    .buildContextualGuidanceForRoomCode(roomContext.detail().code());
            List<RoomSummaryResponse> nearbyActiveRooms = findNearestActiveRoomsForContextual(
                    roomContext.detail().buildingCode()
            );
            return new RoomMapDetailResponse(
                    roomContext.detail(),
                    List.of(),
                    nearbyActiveRooms,
                    shiftResolution.shiftCode().name(),
                    shiftResolution.previewNextShift(),
                    true,
                    guidance
            );
        }

        List<DeskMutationRepository.DeskWithHolderRow> desks = deskMutationRepository
                .findDesksWithHoldersByRoomId(roomContext.roomId());
        Map<Long, List<OutletPortDto>> portsByDesk = deskMutationRepository
                .findPortsByRoomId(roomContext.roomId());
        EffectiveDeskAvailabilityCalculator.CameraRuntimeState cameraState = resolveCameraState(roomContext);
        Map<Long, VisionRepository.VisionDeskRow> visionByDesk = resolveVisionDeskMap(roomContext);

        List<DeskNodeDto> deskNodes = desks.stream()
                .map(row -> toDeskNode(
                        row.desk(),
                        portsByDesk.getOrDefault(row.desk().id(), List.of()),
                        row.activeHolderCode(),
                        row.crowdOverrideStatus(),
                        cameraState,
                        visionByDesk.get(row.desk().id()),
                        availabilityCalculator
                ))
                .toList();

        List<DeskMutationRepository.NearbyRoomCandidate> candidates = roomMapCacheReader
                .findNearbyAvailableRoomsCached(roomContext.roomId());
        List<RoomSummaryResponse> nearbyRooms = rankNearbyAvailableRooms(
                roomContext.detail().buildingCode(),
                roomContext.detail().floorNumber(),
                roomContext.mapX(),
                roomContext.mapZ(),
                candidates
        );

        return new RoomMapDetailResponse(
                roomContext.detail(),
                deskNodes,
                nearbyRooms,
                shiftResolution.shiftCode().name(),
                shiftResolution.previewNextShift(),
                false,
                null
        );
    }

    public FloorMapResponse getFloorMap(
            String rawBuildingCode,
            int floorNumber,
            String requestedShiftCode
    ) {
        InputGuards.rejectNullBytes("buildingCode", rawBuildingCode);
        InputGuards.rejectNullBytes("shiftCode", requestedShiftCode);
        String normalizedBuilding = RoomCodeNormalizer.normalizeBuildingCode(rawBuildingCode);
        if (normalizedBuilding.isEmpty()) {
            throw new BadRequestException(
                    "Building code must not be blank.",
                    List.of(new FieldViolation("buildingCode", "must not be blank"))
            );
        }
        if (floorNumber < 1) {
            throw new BadRequestException(
                    "Floor number must be at least 1.",
                    List.of(new FieldViolation("floorNumber", "must be greater than or equal to 1"))
            );
        }

        ShiftResolution shiftResolution = shiftService.resolveTargetShift(requestedShiftCode);
        BuildingEntity building = resolveBuildingOrThrow(normalizedBuilding);
        if (floorNumber > building.getFloorCount()) {
            throw new ResourceNotFoundException(
                    "Floor " + floorNumber + " not found in building " + building.getCode() + "."
            );
        }

        boolean buildingViewOnly = !building.isPowerlinkEnabled();
        BuildingFloorSummaryDto floorMeta = roomMapCacheReader
                .findFloorMetaCached(building.getId(), floorNumber)
                .orElse(null);
        ContextualRoomGuidanceResponse guidance = buildingViewOnly
                ? roomQueryService.buildContextualGuidanceForBuilding(building)
                : null;

        List<DeskMutationRepository.RoomContext> floorRooms = roomMapCacheReader
                .findFloorRoomsCached(building.getId(), floorNumber);
        if (floorRooms.isEmpty()) {
            return new FloorMapResponse(
                    building.getCode(),
                    floorNumber,
                    shiftResolution.shiftCode().name(),
                    shiftResolution.previewNextShift(),
                    List.of(),
                    buildingViewOnly,
                    floorMeta,
                    guidance
            );
        }

        List<Long> poweredRoomIds = floorRooms.stream()
                .filter(ctx -> !ctx.detail().viewOnly())
                .map(ctx -> ctx.roomId())
                .toList();
        Map<Long, List<DeskMutationRepository.DeskWithHolderRow>> desksByRoom = poweredRoomIds.isEmpty()
                ? Map.of()
                : deskMutationRepository.findDesksWithHoldersByRoomIds(poweredRoomIds);
        Map<Long, List<OutletPortDto>> portsByDesk = poweredRoomIds.isEmpty()
                ? Map.of()
                : deskMutationRepository.findPortsByRoomIds(poweredRoomIds);
        List<Long> cameraRoomIds = (visionProperties.enabled() && visionRepository != null)
                ? floorRooms.stream()
                        .filter(ctx -> !ctx.detail().viewOnly() && ctx.detail().hasCamera())
                        .map(ctx -> ctx.roomId())
                        .toList()
                : List.of();
        Map<Long, VisionRepository.RoomCameraRow> camerasByRoom = cameraRoomIds.isEmpty()
                ? Map.of()
                : visionRepository.findCamerasByRoomIds(cameraRoomIds);
        Map<Long, VisionRepository.VisionDeskRow> visionByDesk = cameraRoomIds.isEmpty()
                ? Map.of()
                : visionRepository.findDeskStatesByRoomIds(cameraRoomIds);

        List<RoomMapDetailResponse> roomDetails = floorRooms.stream()
                .map(roomContext -> {
                    boolean roomViewOnly = roomContext.detail().viewOnly();
                    VisionRepository.RoomCameraRow roomCamera = camerasByRoom.get(roomContext.roomId());
                    EffectiveDeskAvailabilityCalculator.CameraRuntimeState cameraState =
                            roomCamera == null ? null : roomCamera.toRuntimeState();
                    List<DeskNodeDto> deskNodes = roomViewOnly
                            ? List.of()
                            : desksByRoom
                                    .getOrDefault(roomContext.roomId(), List.of())
                                    .stream()
                                    .map(row -> toDeskNode(
                                            row.desk(),
                                            portsByDesk.getOrDefault(row.desk().id(), List.of()),
                                            row.activeHolderCode(),
                                            row.crowdOverrideStatus(),
                                            cameraState,
                                            visionByDesk.get(row.desk().id()),
                                            availabilityCalculator
                                    ))
                                    .toList();
                    return new RoomMapDetailResponse(
                            roomContext.detail(),
                            deskNodes,
                            List.of(),
                            shiftResolution.shiftCode().name(),
                            shiftResolution.previewNextShift(),
                            roomViewOnly,
                            null
                    );
                })
                .toList();

        return new FloorMapResponse(
                building.getCode(),
                floorNumber,
                shiftResolution.shiftCode().name(),
                shiftResolution.previewNextShift(),
                roomDetails,
                buildingViewOnly,
                floorMeta,
                guidance
        );
    }

    private List<RoomSummaryResponse> findNearestActiveRoomsForContextual(String buildingCode) {
        if (roomSummaryCacheReader == null) {
            return List.of();
        }
        return roomQueryService.findNearestActiveBuilding(buildingCode)
                .map(nearest -> roomSummaryCacheReader.findRoomsCached(
                        nearest.getId(), 1, true, null, null
                ).stream().limit(MAX_NEARBY_ROOMS).toList())
                .orElse(List.of());
    }

    private BuildingEntity resolveBuildingOrThrow(String normalizedBuilding) {
        return buildingTopologyService.findAllBuildings().stream()
                .filter(candidate -> normalizedBuilding.equals(candidate.getCode()))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Building not found: " + normalizedBuilding));
    }

    private EffectiveDeskAvailabilityCalculator.CameraRuntimeState resolveCameraState(
            DeskMutationRepository.RoomContext roomContext
    ) {
        if (!visionProperties.enabled() || visionRepository == null || !roomContext.detail().hasCamera()) {
            return null;
        }
        return visionRepository.findCameraByRoomCode(roomContext.detail().code())
                .map(cameraRow -> cameraRow.toRuntimeState())
                .orElse(null);
    }

    private Map<Long, VisionRepository.VisionDeskRow> resolveVisionDeskMap(
            DeskMutationRepository.RoomContext roomContext
    ) {
        if (!visionProperties.enabled() || visionRepository == null || !roomContext.detail().hasCamera()) {
            return Map.of();
        }
        return visionRepository.findDeskStatesByRoomId(roomContext.roomId());
    }

    public static DeskNodeDto toDeskNode(
            DeskMutationRepository.DeskRow desk,
            List<OutletPortDto> ports,
            String rawActiveHolder
    ) {
        return toDeskNode(desk, ports, rawActiveHolder, null, null, null, null);
    }

    public static DeskNodeDto toDeskNode(
            DeskMutationRepository.DeskRow desk,
            List<OutletPortDto> ports,
            String rawActiveHolder,
            String crowdOverrideStatus,
            EffectiveDeskAvailabilityCalculator.CameraRuntimeState cameraState,
            VisionRepository.VisionDeskRow visionRow,
            EffectiveDeskAvailabilityCalculator calculator
    ) {
        List<OutletType> outletTypes = ports.stream()
                .map(port -> port.outletType())
                .distinct()
                .toList();
        boolean extensionCordRecommended =
                desk.zone() == DeskZone.CENTER_NO_OUTLET || desk.extensionCordRecommended();
        boolean hasActiveCheckIn = rawActiveHolder != null && !rawActiveHolder.isBlank();
        EffectiveDeskAvailabilityCalculator.EffectiveDeskState effective = calculator != null
                ? calculator.evaluate(
                        desk.status(),
                        desk.hasOutlet(),
                        desk.freePorts(),
                        hasActiveCheckIn,
                        crowdOverrideStatus,
                        cameraState,
                        visionRow == null ? null : visionRow.toSnapshot()
                )
                : new EffectiveDeskAvailabilityCalculator().evaluate(
                        desk.status(),
                        desk.hasOutlet(),
                        desk.freePorts(),
                        hasActiveCheckIn,
                        crowdOverrideStatus,
                        cameraState,
                        visionRow == null ? null : visionRow.toSnapshot()
                );
        return new DeskNodeDto(
                desk.id(),
                desk.deskCode(),
                desk.gridX(),
                desk.gridY(),
                desk.elevationLevel(),
                desk.zone(),
                desk.hasOutlet(),
                effective.effectiveStatus(),
                desk.totalPorts(),
                effective.effectiveFreePorts(),
                outletTypes,
                extensionCordRecommended,
                maskStudentCode(rawActiveHolder),
                desk.lastVerifiedAt(),
                ports,
                effective.provenance(),
                effective.visionStatus(),
                effective.visionObservedAt(),
                effective.advisoryFlag()
        );
    }

    public static String maskStudentCode(String studentCode) {
        if (studentCode == null || studentCode.isBlank()) {
            return null;
        }
        String trimmed = studentCode.trim();
        int prefixLength = Math.min(MASK_PREFIX_LENGTH, trimmed.length());
        return trimmed.substring(0, prefixLength) + "****";
    }

    public static List<RoomSummaryResponse> rankNearbyAvailableRooms(
            String currentBuildingCode,
            int currentFloorNumber,
            double currentMapX,
            double currentMapZ,
            List<DeskMutationRepository.NearbyRoomCandidate> candidates
    ) {
        return candidates.stream()
                .filter(c -> c.summary().buildingCode().equals(currentBuildingCode))
                .sorted(Comparator
                        .comparingInt((DeskMutationRepository.NearbyRoomCandidate c) ->
                                Math.abs(c.summary().floorNumber() - currentFloorNumber))
                        .thenComparingDouble(c -> CampusDistanceCalculator.distanceMeters(
                                currentMapX,
                                currentMapZ,
                                c.mapX(),
                                c.mapZ()
                        ))
                        .thenComparingInt(c -> -c.summary().freePorts())
                        .thenComparing(c -> c.summary().code()))
                .map(candidate -> candidate.summary())
                .limit(MAX_NEARBY_ROOMS)
                .toList();
    }

    private ResourceNotFoundException buildNotFoundException(String normalizedCode) {
        ContextualRoomGuidanceResponse guidance = roomQueryService
                .buildContextualGuidanceForRoomCode(normalizedCode);
        if (guidance != null) {
            return new ResourceNotFoundException(
                    "Room " + normalizedCode + " is in contextual landmark "
                            + guidance.buildingCode()
                            + ". Nearest Hust Power-enabled building is "
                            + guidance.nearestActiveBuildingCode() + "."
            );
        }
        return new ResourceNotFoundException("Room not found: " + normalizedCode);
    }
}
