package vn.edu.hust.powerlink.topology;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.config.TimeConfig;

class RoomQueryServiceTest {

    private static final List<BuildingEntity> BUILDINGS = List.of(
            building(1L, "D9", "Giảng đường D9", "Lecture Hall D9", "D9講義棟", true, 18.0, 10.0),
            building(2L, "TQB", "Thư viện TQB", "TQB Library", "TQB図書館", true, -2.0, 14.0),
            building(3L, "D4", "Giảng đường D4", "Lecture Hall D4", "D4講義棟", true, -36.0, -18.0),
            building(4L, "TC", "Tòa nhà TC", "TC Hall", "TC講義棟", true, 38.0, 44.0),
            building(7L, "C7", "Tòa nhà C7", "Building C7", "C7棟", false, 36.0, -34.0),
            building(9L, "D3-5", "Giảng đường D3-5", "Connector D3-5", "D3-5棟", false, 36.0, -4.0),
            building(11L, "D6", "Giảng đường D6", "Lecture Hall D6", "D6講義棟", false, -36.0, -6.0),
            building(14L, "B1", "Tòa nhà B1", "Building B1", "B1棟", false, -34.0, 34.0)
    );

    private static final List<ClassShiftEntity> SHIFTS = List.of(
            new ClassShiftEntity(1L, "CA_1", "Ca 1", "Shift 1", "1限", LocalTime.of(6, 45), LocalTime.of(9, 15), 1),
            new ClassShiftEntity(2L, "CA_2", "Ca 2", "Shift 2", "2限", LocalTime.of(9, 20), LocalTime.of(11, 50), 2),
            new ClassShiftEntity(3L, "CA_3", "Ca 3", "Shift 3", "3限", LocalTime.of(12, 30), LocalTime.of(15, 0), 3),
            new ClassShiftEntity(4L, "CA_4", "Ca 4", "Shift 4", "4限", LocalTime.of(15, 5), LocalTime.of(17, 35), 4),
            new ClassShiftEntity(
                    5L, "SELF_STUDY", "Giờ tự học", "Self-Study", "自習",
                    LocalTime.of(17, 45), LocalTime.of(21, 30), 5
            )
    );

    @Test
    void extractsBuildingPrefixesCorrectlyAcrossHustFormats() {
        assertThat(RoomQueryService.extractBuildingPrefix("D3-5-201")).isEqualTo("D3-5");
        assertThat(RoomQueryService.extractBuildingPrefix("D3-5")).isEqualTo("D3-5");
        assertThat(RoomQueryService.extractBuildingPrefix("C7-E301")).isEqualTo("C7");
        assertThat(RoomQueryService.extractBuildingPrefix("B1-301a")).isEqualTo("B1");
        assertThat(RoomQueryService.extractBuildingPrefix("TQB-301")).isEqualTo("TQB");
        assertThat(RoomQueryService.extractBuildingPrefix("D9-306")).isEqualTo("D9");
    }

    @Test
    void returnsContextualGuidanceWithNearestActiveBuildingAndFallbackRoomsForLandmarkQueries() {
        RoomSummaryCacheReader cacheReader = mock(RoomSummaryCacheReader.class);
        RoomSummaryResponse d9Room = summary("D9-306", "D9", 3);
        RoomSummaryResponse tqbRoom = summary("TQB-301", "TQB", 3);
        RoomSummaryResponse d4Room = summary("D4-302", "D4", 3);
        when(cacheReader.findRoomsCached(eq(1L), anyInt(), anyBoolean(), any(), isNull()))
                .thenReturn(List.of(d9Room));
        when(cacheReader.findRoomsCached(eq(2L), anyInt(), anyBoolean(), any(), isNull()))
                .thenReturn(List.of(tqbRoom));
        when(cacheReader.findRoomsCached(eq(3L), anyInt(), anyBoolean(), any(), isNull()))
                .thenReturn(List.of(d4Room));

        RoomQueryService service = createService(cacheReader, LocalTime.of(22, 0));

        RoomsResponse d35 = service.findRooms(new RoomFilterRequest(null, null, null, null, null, "D3,5-201"));
        assertThat(d35.rooms()).containsExactly(d9Room);
        assertThat(d35.resolvedShiftCode()).isEqualTo("CA_1");
        assertThat(d35.previewNextShift()).isTrue();
        assertThat(d35.contextualGuidance()).isNotNull();
        assertThat(d35.contextualGuidance().requestedQuery()).isEqualTo("D3,5-201");
        assertThat(d35.contextualGuidance().normalizedCode()).isEqualTo("D3-5-201");
        assertThat(d35.contextualGuidance().buildingCode()).isEqualTo("D3-5");
        assertThat(d35.contextualGuidance().landmarkBuildingCode()).isEqualTo("D3-5");
        assertThat(d35.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("D9");
        assertThat(d35.contextualGuidance().guidanceVi())
                .contains("D3-5")
                .contains("D9")
                .contains("Hust Power")
                .doesNotContain("PowerLink");
        assertThat(d35.contextualGuidance().guidanceEn())
                .contains("Hust Power")
                .doesNotContain("PowerLink");
        assertThat(d35.contextualGuidance().guidanceJa())
                .contains("Hust Power")
                .doesNotContain("PowerLink");
        assertThat(d35.contextualGuidance().distanceMeters()).isGreaterThan(0.0);
        assertThat(d35.contextualGuidance().walkMinutes()).isGreaterThanOrEqualTo(1);

        RoomsResponse c7 = service.findRooms(new RoomFilterRequest(null, "CA_2", null, null, null, "C7-E301"));
        assertThat(c7.resolvedShiftCode()).isEqualTo("CA_2");
        assertThat(c7.previewNextShift()).isFalse();
        assertThat(c7.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("D9");
        assertThat(c7.rooms()).containsExactly(d9Room);

        RoomsResponse b1 = service.findRooms(new RoomFilterRequest(null, null, null, null, null, "B1-301a"));
        assertThat(b1.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("TQB");
        assertThat(b1.rooms()).containsExactly(tqbRoom);

        RoomsResponse d6 = service.findRooms(new RoomFilterRequest("D6", null, null, null, null, null));
        assertThat(d6.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("D4");
        assertThat(d6.rooms()).containsExactly(d4Room);

        verify(cacheReader, times(2)).findRoomsCached(eq(1L), eq(1), eq(false), isNull(), isNull());
    }

    @Test
    void forwardsNormalizedBuildingAndQueryToCachedReaderForActiveBuilding() {
        RoomSummaryCacheReader cacheReader = mock(RoomSummaryCacheReader.class);
        RoomSummaryResponse sampleRoom = summary("TQB-301", "TQB", 3);
        when(cacheReader.findRoomsCached(any(), anyInt(), anyBoolean(), any(), anyString()))
                .thenReturn(List.of(sampleRoom));

        RoomQueryService service = createService(cacheReader, LocalTime.of(8, 0));
        RoomsResponse response = service.findRooms(
                new RoomFilterRequest("tqb", null, true, 2, OutletType.USB_C, "TQB-P301")
        );

        assertThat(response.contextualGuidance()).isNull();
        assertThat(response.previewNextShift()).isFalse();
        assertThat(response.resolvedShiftCode()).isEqualTo("CA_1");
        assertThat(response.rooms()).containsExactly(sampleRoom);
    }

    @Test
    void handlesZeroEnabledBuildingsGracefullyWithoutThrowing() {
        RoomSummaryCacheReader cacheReader = mock(RoomSummaryCacheReader.class);
        ClassShiftRepository shiftRepo = mock(ClassShiftRepository.class);
        when(shiftRepo.findAllByOrderBySortOrderAsc()).thenReturn(SHIFTS);
        ZonedDateTime nowIct = ZonedDateTime.of(LocalDate.of(2026, 12, 2), LocalTime.of(8, 0), TimeConfig.HUST_ZONE);
        ShiftService shiftService = new ShiftService(
                new ShiftReferenceLoader(shiftRepo),
                Clock.fixed(nowIct.toInstant(), TimeConfig.HUST_ZONE)
        );
        BuildingTopologyService topologyService = mock(BuildingTopologyService.class);
        when(topologyService.findAllBuildings()).thenReturn(List.of(
                building(7L, "C7", "Tòa nhà C7", "Building C7", "C7棟", false, 36.0, -34.0)
        ));
        RoomQueryService service = new RoomQueryService(shiftService, topologyService, cacheReader);

        RoomsResponse response = service.findRooms(new RoomFilterRequest("C7", null, null, null, null, "C7-E301"));
        assertThat(response.rooms()).isEmpty();
        assertThat(response.contextualGuidance()).isNull();
        assertThat(service.buildContextualGuidanceForRoomCode("C7-E301")).isNull();
    }

    @Test
    void preservesRoomEstimatedProvenanceFlagFromCatalog() {
        RoomSummaryCacheReader cacheReader = mock(RoomSummaryCacheReader.class);
        when(cacheReader.findRoomsCached(eq(1L), eq(1), eq(false), isNull(), isNull()))
                .thenReturn(List.of(
                        summary("D9-302", "D9", 3, false),
                        summary("D9-101", "D9", 1, true)
                ));
        RoomQueryService service = createService(cacheReader, LocalTime.of(10, 0));

        RoomsResponse response = service.findRooms(new RoomFilterRequest("D9", "CA_2", null, null, null, null));

        assertThat(response.rooms()).hasSize(2);
        assertThat(response.rooms().get(0).code()).isEqualTo("D9-302");
        assertThat(response.rooms().get(0).isEstimated()).isFalse();
        assertThat(response.rooms().get(1).code()).isEqualTo("D9-101");
        assertThat(response.rooms().get(1).isEstimated()).isTrue();
    }

    private RoomQueryService createService(RoomSummaryCacheReader cacheReader, LocalTime time) {
        ClassShiftRepository shiftRepo = mock(ClassShiftRepository.class);
        when(shiftRepo.findAllByOrderBySortOrderAsc()).thenReturn(SHIFTS);
        ZonedDateTime nowIct = ZonedDateTime.of(LocalDate.of(2026, 12, 2), time, TimeConfig.HUST_ZONE);
        ShiftService shiftService = new ShiftService(
                new ShiftReferenceLoader(shiftRepo),
                Clock.fixed(nowIct.toInstant(), TimeConfig.HUST_ZONE)
        );
        BuildingTopologyService buildingTopologyService = mock(BuildingTopologyService.class);
        when(buildingTopologyService.findAllBuildings()).thenReturn(BUILDINGS);
        return new RoomQueryService(shiftService, buildingTopologyService, cacheReader);
    }

    private static RoomSummaryResponse summary(String code, String buildingCode, int floor) {
        return summary(code, buildingCode, floor, false);
    }

    private static RoomSummaryResponse summary(String code, String buildingCode, int floor, boolean isEstimated) {
        return new RoomSummaryResponse(
                code, code, code, code,
                buildingCode, floor, "LIBRARY_STUDY", 48, 4.0, 4.0, "QUIET", true,
                20, 20, 8, 12, 8, List.of(OutletType.TWO_PIN, OutletType.THREE_PIN, OutletType.USB_C),
                isEstimated
        );
    }

    private static BuildingEntity building(
            Long id,
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            boolean enabled,
            double mapX,
            double mapZ
    ) {
        return new BuildingEntity(
                id, code, nameVi, nameEn, nameJa, "ZONE", enabled,
                mapX, mapZ, 15.0, 8.0, 5, 5.0, "LECTURE_SLAB", "cues"
        );
    }
}
