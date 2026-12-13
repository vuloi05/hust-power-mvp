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

        Long buildingId = null;
        BuildingEntity selectedBuilding = null;
        if (!normalizedBuilding.isEmpty()) {
            selectedBuilding = buildingsByCode.get(normalizedBuilding);
            if (selectedBuilding == null) {
                return new RoomsResponse(
                        List.of(),
                        shiftResolution.shiftCode().name(),
                        shiftResolution.previewNextShift(),
                        null,
                        0
                );
            }
            buildingId = selectedBuilding.getId();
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
        int excludedViewOnlyCount = filterAvailable
                ? roomSummaryCacheReader.countExcludedViewOnlyRoomsCached(buildingId, queryPattern)
                : 0;

        ContextualRoomGuidanceResponse guidance = resolveGuidanceForQuery(
                selectedBuilding,
                normalizedQuery,
                filter.query(),
                buildingsByCode,
                allBuildings
        );

        return new RoomsResponse(
                rooms,
                shiftResolution.shiftCode().name(),
                shiftResolution.previewNextShift(),
                guidance,
                excludedViewOnlyCount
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

    public ContextualRoomGuidanceResponse buildContextualGuidanceForBuilding(BuildingEntity landmark) {
        if (landmark == null || landmark.isPowerlinkEnabled()) {
            return null;
        }
        List<BuildingEntity> allBuildings = buildingTopologyService.findAllBuildings();
        return buildGuidanceResolution(
                landmark.getCode(),
                landmark.getCode(),
                landmark,
                allBuildings
        ).map(resolution -> resolution.guidance()).orElse(null);
    }

    public Optional<BuildingEntity> findNearestActiveBuilding(String landmarkBuildingCode) {
        List<BuildingEntity> allBuildings = buildingTopologyService.findAllBuildings();
        Optional<BuildingEntity> landmarkOpt = allBuildings.stream()
                .filter(b -> b.getCode().equals(landmarkBuildingCode))
                .findFirst();
        if (landmarkOpt.isEmpty()) {
            return Optional.empty();
        }
        BuildingEntity landmark = landmarkOpt.get();
        return allBuildings.stream()
                .filter(candidate -> candidate.isPowerlinkEnabled())
                .min(Comparator
                        .comparingDouble((BuildingEntity candidate) -> CampusDistanceCalculator.distanceMeters(
                                landmark.getMapX(),
                                landmark.getMapZ(),
                                candidate.getMapX(),
                                candidate.getMapZ()
                        ))
                        .thenComparingLong(candidate -> candidate.getId()));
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

    private ContextualRoomGuidanceResponse resolveGuidanceForQuery(
            BuildingEntity selectedBuilding,
            String normalizedQuery,
            String rawQuery,
            Map<String, BuildingEntity> buildingsByCode,
            List<BuildingEntity> allBuildings
    ) {
        BuildingEntity landmark = null;
        String queriedCode = null;
        if (selectedBuilding != null && !selectedBuilding.isPowerlinkEnabled()) {
            landmark = selectedBuilding;
            queriedCode = normalizedQuery.isEmpty() ? selectedBuilding.getCode() : normalizedQuery;
        } else if (selectedBuilding == null && !normalizedQuery.isEmpty()) {
            String queryBuildingCode = extractBuildingPrefix(normalizedQuery);
            if (queryBuildingCode != null) {
                BuildingEntity queryBuilding = buildingsByCode.get(queryBuildingCode);
                if (queryBuilding != null && !queryBuilding.isPowerlinkEnabled()) {
                    landmark = queryBuilding;
                    queriedCode = normalizedQuery;
                }
            }
        }
        if (landmark == null) {
            return null;
        }
        String requestedQuery = (rawQuery != null && !rawQuery.isBlank())
                ? rawQuery.trim()
                : queriedCode;
        return buildGuidanceResolution(requestedQuery, queriedCode, landmark, allBuildings)
                .map(resolution -> resolution.guidance())
                .orElse(null);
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

    private record GuidanceResolution(
            ContextualRoomGuidanceResponse guidance,
            BuildingEntity nearestActive
    ) {
    }
}
