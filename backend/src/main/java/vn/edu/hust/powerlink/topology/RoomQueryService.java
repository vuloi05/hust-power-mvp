package vn.edu.hust.powerlink.topology;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.util.CampusDistanceCalculator;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;

@Service
@Transactional(readOnly = true)
public class RoomQueryService {

    private static final String D35_BUILDING = "D3-5";
    private static final String D35_PREFIX = "D3-5-";

    private final ShiftService shiftService;
    private final BuildingTopologyService buildingTopologyService;
    private final RoomSummaryCacheReader roomSummaryCacheReader;

    public RoomQueryService(
            ShiftService shiftService,
            BuildingTopologyService buildingTopologyService,
            RoomSummaryCacheReader roomSummaryCacheReader
    ) {
        this.shiftService = shiftService;
        this.buildingTopologyService = buildingTopologyService;
        this.roomSummaryCacheReader = roomSummaryCacheReader;
    }

    public RoomsResponse findRooms(RoomFilterRequest filter) {
        InputGuards.rejectNullBytes("buildingCode", filter.buildingCode());
        InputGuards.rejectNullBytes("shiftCode", filter.shiftCode());
        InputGuards.rejectNullBytes("query", filter.query());
        ShiftResolution shiftResolution = shiftService.resolveTargetShift(filter.shiftCode());
        String normalizedBuilding = RoomCodeNormalizer.normalizeBuildingCode(filter.buildingCode());
        String normalizedQuery = RoomCodeNormalizer.normalizeRoomCode(filter.query());
        boolean filterAvailable = Boolean.TRUE.equals(filter.onlyAvailable())
                || filter.minFreePorts() != null
                || filter.outletType() != null;
        int deskMinPorts = filter.minFreePorts() != null ? filter.minFreePorts() : 1;

        List<BuildingEntity> allBuildings = buildingTopologyService.findAllBuildings();
        Map<String, BuildingEntity> buildingsByCode = allBuildings.stream()
                .collect(Collectors.toMap(building -> building.getCode(), Function.identity()));

        ContextualMatch contextualMatch = detectContextualBuilding(
                normalizedBuilding,
                normalizedQuery,
                buildingsByCode
        );
        if (contextualMatch != null) {
            String requestedQuery = (filter.query() != null && !filter.query().isBlank())
                    ? filter.query().trim()
                    : contextualMatch.queriedCode();
            Optional<GuidanceResolution> resolution = buildGuidanceResolution(
                    requestedQuery,
                    contextualMatch.queriedCode(),
                    contextualMatch.building(),
                    allBuildings
            );
            if (resolution.isEmpty()) {
                return new RoomsResponse(
                        List.of(),
                        shiftResolution.shiftCode().name(),
                        shiftResolution.previewNextShift(),
                        null
                );
            }
            List<RoomSummaryResponse> fallbackRooms = roomSummaryCacheReader.findRoomsCached(
                    resolution.get().nearestActive().getId(),
                    deskMinPorts,
                    filterAvailable,
                    filter.outletType(),
                    null
            );
            return new RoomsResponse(
                    fallbackRooms,
                    shiftResolution.shiftCode().name(),
                    shiftResolution.previewNextShift(),
                    resolution.get().guidance()
            );
        }

        Long buildingId = null;
        if (!normalizedBuilding.isEmpty()) {
            BuildingEntity selected = buildingsByCode.get(normalizedBuilding);
            if (selected == null) {
                return new RoomsResponse(
                        List.of(),
                        shiftResolution.shiftCode().name(),
                        shiftResolution.previewNextShift(),
                        null
                );
            }
            buildingId = selected.getId();
        }

        String queryPattern = normalizedQuery.isEmpty()
                ? null
                : "%" + escapeLike(normalizedQuery.toUpperCase(Locale.ROOT)) + "%";

        List<RoomSummaryResponse> rooms = roomSummaryCacheReader.findRoomsCached(
                buildingId,
                deskMinPorts,
                filterAvailable,
                filter.outletType(),
                queryPattern
        );

        return new RoomsResponse(
                rooms,
                shiftResolution.shiftCode().name(),
                shiftResolution.previewNextShift(),
                null
        );
    }

    public ContextualRoomGuidanceResponse buildContextualGuidanceForRoomCode(String normalizedRoomCode) {
        String prefix = extractBuildingPrefix(normalizedRoomCode);
        if (prefix == null) {
            return null;
        }
        List<BuildingEntity> allBuildings = buildingTopologyService.findAllBuildings();
        for (BuildingEntity building : allBuildings) {
            if (building.getCode().equals(prefix) && !building.isPowerlinkEnabled()) {
                return buildGuidanceResolution(
                        normalizedRoomCode,
                        normalizedRoomCode,
                        building,
                        allBuildings
                ).map(resolution -> resolution.guidance()).orElse(null);
            }
        }
        return null;
    }

    public static String extractBuildingPrefix(String normalizedCode) {
        if (normalizedCode == null || normalizedCode.isBlank()) {
            return null;
        }
        if (D35_BUILDING.equals(normalizedCode) || normalizedCode.startsWith(D35_PREFIX)) {
            return D35_BUILDING;
        }
        int dashIndex = normalizedCode.indexOf('-');
        if (dashIndex > 0) {
            return normalizedCode.substring(0, dashIndex);
        }
        return normalizedCode;
    }

    private ContextualMatch detectContextualBuilding(
            String normalizedBuilding,
            String normalizedQuery,
            Map<String, BuildingEntity> buildingsByCode
    ) {
        if (!normalizedBuilding.isEmpty()) {
            BuildingEntity building = buildingsByCode.get(normalizedBuilding);
            if (building != null && !building.isPowerlinkEnabled()) {
                String queried = normalizedQuery.isEmpty() ? normalizedBuilding : normalizedQuery;
                return new ContextualMatch(queried, building);
            }
        }
        if (!normalizedQuery.isEmpty()) {
            String queryBuildingCode = extractBuildingPrefix(normalizedQuery);
            if (queryBuildingCode != null) {
                BuildingEntity queryBuilding = buildingsByCode.get(queryBuildingCode);
                boolean buildingMatchesOrUnspecified = normalizedBuilding.isEmpty()
                        || normalizedBuilding.equals(queryBuildingCode);
                if (buildingMatchesOrUnspecified && queryBuilding != null && !queryBuilding.isPowerlinkEnabled()) {
                    return new ContextualMatch(normalizedQuery, queryBuilding);
                }
            }
        }
        return null;
    }

    private Optional<GuidanceResolution> buildGuidanceResolution(
            String requestedQuery,
            String queriedCode,
            BuildingEntity landmark,
            List<BuildingEntity> allBuildings
    ) {
        Optional<BuildingEntity> nearestActiveOpt = allBuildings.stream()
                .filter(candidate -> candidate.isPowerlinkEnabled())
                .min(Comparator
                        .comparingDouble((BuildingEntity candidate) -> CampusDistanceCalculator.distanceMeters(
                                landmark.getMapX(),
                                landmark.getMapZ(),
                                candidate.getMapX(),
                                candidate.getMapZ()
                        ))
                        .thenComparingLong(candidate -> candidate.getId()));
        if (nearestActiveOpt.isEmpty()) {
            return Optional.empty();
        }
        BuildingEntity nearestActive = nearestActiveOpt.get();

        double distanceMeters = CampusDistanceCalculator.distanceMeters(
                landmark.getMapX(),
                landmark.getMapZ(),
                nearestActive.getMapX(),
                nearestActive.getMapZ()
        );
        int walkMinutes = CampusDistanceCalculator.estimatedWalkMinutes(distanceMeters);

        String messageVi = String.format(
                Locale.ROOT,
                "Tòa %s là mốc khuôn viên tham khảo. Tòa Hust Power gần nhất là %s (%s, cách %.1f m, ~%d phút đi bộ).",
                landmark.getCode(),
                nearestActive.getCode(),
                nearestActive.getNameVi(),
                distanceMeters,
                walkMinutes
        );
        String messageEn = String.format(
                Locale.ROOT,
                "Building %s is a campus landmark. Nearest Hust Power building is %s (%s, ~%.1f m, %d min walk).",
                landmark.getCode(),
                nearestActive.getCode(),
                nearestActive.getNameEn(),
                distanceMeters,
                walkMinutes
        );
        String messageJa = String.format(
                Locale.ROOT,
                "%s棟は案内ランドマークです。最寄りのHust Power対応棟は%s（%s、約%.1f m・徒歩約%d分）です。",
                landmark.getCode(),
                nearestActive.getCode(),
                nearestActive.getNameJa(),
                distanceMeters,
                walkMinutes
        );

        ContextualRoomGuidanceResponse guidance = new ContextualRoomGuidanceResponse(
                queriedCode,
                landmark.getCode(),
                nearestActive.getCode(),
                distanceMeters,
                walkMinutes,
                messageVi,
                messageEn,
                messageJa,
                requestedQuery,
                queriedCode,
                landmark.getCode(),
                landmark.getNameVi(),
                landmark.getNameEn(),
                landmark.getNameJa(),
                messageVi,
                messageEn,
                messageJa
        );
        return Optional.of(new GuidanceResolution(guidance, nearestActive));
    }

    private String escapeLike(String value) {
        return value
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }

    private record ContextualMatch(String queriedCode, BuildingEntity building) {
    }

    private record GuidanceResolution(
            ContextualRoomGuidanceResponse guidance,
            BuildingEntity nearestActive
    ) {
    }
}
