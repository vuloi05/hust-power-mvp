package vn.edu.hust.powerlink.outlet;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.util.CampusDistanceCalculator;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.topology.BuildingEntity;
import vn.edu.hust.powerlink.topology.BuildingTopologyService;
import vn.edu.hust.powerlink.topology.ContextualRoomGuidanceResponse;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.topology.RoomQueryService;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;
import vn.edu.hust.powerlink.topology.ShiftResolution;
import vn.edu.hust.powerlink.topology.ShiftService;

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

    public RoomMapService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            RoomQueryService roomQueryService,
            RoomMapCacheReader roomMapCacheReader,
            BuildingTopologyService buildingTopologyService
    ) {
        this.deskMutationRepository = deskMutationRepository;
        this.shiftService = shiftService;
        this.roomQueryService = roomQueryService;
        this.roomMapCacheReader = roomMapCacheReader;
        this.buildingTopologyService = buildingTopologyService;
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

        List<DeskMutationRepository.DeskWithHolderRow> desks = deskMutationRepository
                .findDesksWithHoldersByRoomId(roomContext.roomId());
        Map<Long, List<OutletPortDto>> portsByDesk = deskMutationRepository
                .findPortsByRoomId(roomContext.roomId());

        List<DeskNodeDto> deskNodes = desks.stream()
                .map(row -> toDeskNode(
                        row.desk(),
                        portsByDesk.getOrDefault(row.desk().id(), List.of()),
                        row.activeHolderCode()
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
                shiftResolution.previewNextShift()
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

        ShiftResolution shiftResolution = shiftService.resolveTargetShift(requestedShiftCode);
        BuildingEntity building = resolveBuildingOrThrow(normalizedBuilding);
        if (floorNumber < 1 || floorNumber > building.getFloorCount()) {
            throw new ResourceNotFoundException(
                    "Floor " + floorNumber + " not found in building " + building.getCode() + "."
            );
        }

        List<DeskMutationRepository.RoomContext> floorRooms = roomMapCacheReader
                .findFloorRoomsCached(building.getId(), floorNumber);
        if (floorRooms.isEmpty()) {
            return new FloorMapResponse(
                    building.getCode(),
                    floorNumber,
                    shiftResolution.shiftCode().name(),
                    shiftResolution.previewNextShift(),
                    List.of()
            );
        }

        List<Long> roomIds = floorRooms.stream()
                .map(ctx -> ctx.roomId())
                .toList();
        Map<Long, List<DeskMutationRepository.DeskWithHolderRow>> desksByRoom =
                deskMutationRepository.findDesksWithHoldersByRoomIds(roomIds);
        Map<Long, List<OutletPortDto>> portsByDesk =
                deskMutationRepository.findPortsByRoomIds(roomIds);

        List<RoomMapDetailResponse> roomDetails = floorRooms.stream()
                .map(roomContext -> {
                    List<DeskNodeDto> deskNodes = desksByRoom
                            .getOrDefault(roomContext.roomId(), List.of())
                            .stream()
                            .map(row -> toDeskNode(
                                    row.desk(),
                                    portsByDesk.getOrDefault(row.desk().id(), List.of()),
                                    row.activeHolderCode()
                            ))
                            .toList();
                    return new RoomMapDetailResponse(
                            roomContext.detail(),
                            deskNodes,
                            List.of(),
                            shiftResolution.shiftCode().name(),
                            shiftResolution.previewNextShift()
                    );
                })
                .toList();

        return new FloorMapResponse(
                building.getCode(),
                floorNumber,
                shiftResolution.shiftCode().name(),
                shiftResolution.previewNextShift(),
                roomDetails
        );
    }

    private BuildingEntity resolveBuildingOrThrow(String normalizedBuilding) {
        BuildingEntity building = buildingTopologyService.findAllBuildings().stream()
                .filter(candidate -> normalizedBuilding.equals(candidate.getCode()))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Building not found: " + normalizedBuilding));
        if (!building.isPowerlinkEnabled()) {
            throw buildNotFoundException(normalizedBuilding);
        }
        return building;
    }

    public static DeskNodeDto toDeskNode(
            DeskMutationRepository.DeskRow desk,
            List<OutletPortDto> ports,
            String rawActiveHolder
    ) {
        List<OutletType> outletTypes = ports.stream()
                .map(port -> port.outletType())
                .distinct()
                .toList();
        boolean extensionCordRecommended =
                desk.zone() == DeskZone.CENTER_NO_OUTLET || desk.extensionCordRecommended();
        return new DeskNodeDto(
                desk.id(),
                desk.deskCode(),
                desk.gridX(),
                desk.gridY(),
                desk.elevationLevel(),
                desk.zone(),
                desk.hasOutlet(),
                desk.status(),
                desk.totalPorts(),
                desk.freePorts(),
                outletTypes,
                extensionCordRecommended,
                maskStudentCode(rawActiveHolder),
                desk.lastVerifiedAt(),
                ports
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
