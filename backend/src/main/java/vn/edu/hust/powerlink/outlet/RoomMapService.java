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

    public RoomMapService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            RoomQueryService roomQueryService
    ) {
        this.deskMutationRepository = deskMutationRepository;
        this.shiftService = shiftService;
        this.roomQueryService = roomQueryService;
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

        DeskMutationRepository.RoomContext roomContext = deskMutationRepository
                .findRoomContextByCode(normalizedCode)
                .orElseThrow(() -> buildNotFoundException(normalizedCode));

        List<DeskMutationRepository.DeskRow> desks = deskMutationRepository
                .findDesksByRoomId(roomContext.roomId());
        Map<Long, List<OutletPortDto>> portsByDesk = deskMutationRepository
                .findPortsByRoomId(roomContext.roomId());
        Map<Long, String> activeHoldersByDesk = deskMutationRepository
                .findActiveHoldersByRoomId(roomContext.roomId());

        List<DeskNodeDto> deskNodes = desks.stream()
                .map(desk -> toDeskNode(
                        desk,
                        portsByDesk.getOrDefault(desk.id(), List.of()),
                        activeHoldersByDesk.get(desk.id())
                ))
                .toList();

        List<DeskMutationRepository.NearbyRoomCandidate> candidates = deskMutationRepository
                .findNearbyAvailableRooms(roomContext.roomId());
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
