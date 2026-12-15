package vn.edu.hust.powerlink.outlet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.topology.BuildingEntity;
import vn.edu.hust.powerlink.topology.BuildingFloorSummaryDto;
import vn.edu.hust.powerlink.topology.BuildingTopologyService;
import vn.edu.hust.powerlink.topology.ClassShiftEntity;
import vn.edu.hust.powerlink.topology.ClassShiftRepository;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.topology.RoomQueryService;
import vn.edu.hust.powerlink.topology.RoomSummaryCacheReader;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;
import vn.edu.hust.powerlink.topology.ShiftReferenceLoader;
import vn.edu.hust.powerlink.topology.ShiftService;

class RoomMapServiceUnitTest {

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
    void returnsContextualFloorMapWithFloorMetaGuidanceAndZeroDeskQueries() {
        BuildingEntity d9 = new BuildingEntity(
                1L, "D9", "Giảng đường D9", "Lecture Hall D9", "D9講義棟", "ZONE", true,
                18.0, 10.0, 16.0, 7.5, 5, 5.0, "LECTURE_SLAB_HIGHLIGHT", "cues"
        );
        BuildingEntity c7 = new BuildingEntity(
                7L, "C7", "Tòa nhà C7", "Building C7", "C7棟", "ZONE", false,
                36.0, -34.0, 18.0, 16.0, 9, 9.2, "E_SHAPED_TOWER", "cues"
        );
        DeskMutationRepository deskRepo = mock(DeskMutationRepository.class);
        RoomMapCacheReader mapCacheReader = mock(RoomMapCacheReader.class);
        RoomSummaryCacheReader summaryCacheReader = mock(RoomSummaryCacheReader.class);
        BuildingTopologyService topologyService = mock(BuildingTopologyService.class);
        when(topologyService.findAllBuildings()).thenReturn(List.of(d9, c7));

        BuildingFloorSummaryDto floor6Meta = new BuildingFloorSummaryDto(
                6, "ADMIN_OFFICE", "Văn phòng SEEE & SME", "SEEE & SME Offices", "SEEE・SME事務室",
                true, null, null, null
        );
        when(mapCacheReader.findFloorMetaCached(7L, 6)).thenReturn(Optional.of(floor6Meta));
        RoomDetailDto c7E605 = new RoomDetailDto(
                "C7-E605", "Phòng C7-E605", "Room C7-E605", "C7-E605室",
                "C7", 6, "OFFICE_LAB", null, 2.0, 3.0, "QUIET", true, true, true, "S6,S9"
        );
        when(mapCacheReader.findFloorRoomsCached(7L, 6)).thenReturn(List.of(
                new DeskMutationRepository.RoomContext(705L, c7E605, 36.0, -34.0)
        ));

        RoomMapService service = createService(deskRepo, mapCacheReader, summaryCacheReader, topologyService);
        FloorMapResponse response = service.getFloorMap("C7", 6, "CA_2");

        assertThat(response.viewOnly()).isTrue();
        assertThat(response.floorMeta()).isEqualTo(floor6Meta);
        assertThat(response.contextualGuidance()).isNotNull();
        assertThat(response.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("D9");
        assertThat(response.rooms()).hasSize(1);
        assertThat(response.rooms().get(0).viewOnly()).isTrue();
        assertThat(response.rooms().get(0).desks()).isEmpty();
        assertThat(response.rooms().get(0).room().capacitySeats()).isNull();
        verify(deskRepo, never()).findDesksWithHoldersByRoomIds(List.of());
    }

    @Test
    void returnsContextualRoomMapWithNearestActiveBuildingRoomsAndValidatesFloorBounds() {
        BuildingEntity d9 = new BuildingEntity(
                1L, "D9", "Giảng đường D9", "Lecture Hall D9", "D9講義棟", "ZONE", true,
                18.0, 10.0, 16.0, 7.5, 5, 5.0, "LECTURE_SLAB_HIGHLIGHT", "cues"
        );
        BuildingEntity d35 = new BuildingEntity(
                9L, "D3-5", "Giảng đường D3-5", "Connector Hall D3-5", "D3-5棟", "ZONE", false,
                36.0, -4.0, 11.0, 8.0, 5, 5.0, "CONNECTOR_BRIDGE", "cues"
        );
        DeskMutationRepository deskRepo = mock(DeskMutationRepository.class);
        RoomMapCacheReader mapCacheReader = mock(RoomMapCacheReader.class);
        RoomSummaryCacheReader summaryCacheReader = mock(RoomSummaryCacheReader.class);
        BuildingTopologyService topologyService = mock(BuildingTopologyService.class);
        when(topologyService.findAllBuildings()).thenReturn(List.of(d9, d35));

        RoomDetailDto d35Room = new RoomDetailDto(
                "D3-5-201", "Giảng đường D3,5-201", "Hall D3-5-201", "D3,5-201講義室",
                "D3-5", 2, "LECTURE_TIERED", 192, 4.0, 6.0, "MODERATE", true, true, true, "S1,S2"
        );
        when(mapCacheReader.findRoomContextCached("D3-5-201")).thenReturn(Optional.of(
                new DeskMutationRepository.RoomContext(902L, d35Room, 36.0, -4.0)
        ));
        RoomSummaryResponse d9306 = new RoomSummaryResponse(
                "D9-306", "D9-306", "D9-306", "D9-306", "D9", 3, "LECTURE_TIERED", 144,
                4.0, 6.0, "MODERATE", true, 16, 16, 8, 24, 8, List.of(OutletType.TWO_PIN)
        );
        when(summaryCacheReader.findRoomsCached(1L, 1, true, null, null)).thenReturn(List.of(d9306));

        RoomMapService service = createService(deskRepo, mapCacheReader, summaryCacheReader, topologyService);
        RoomMapDetailResponse roomMap = service.getRoomMap("D3,5-201", "CA_2");

        assertThat(roomMap.viewOnly()).isTrue();
        assertThat(roomMap.desks()).isEmpty();
        assertThat(roomMap.contextualGuidance()).isNotNull();
        assertThat(roomMap.contextualGuidance().nearestActiveBuildingCode()).isEqualTo("D9");
        assertThat(roomMap.nearbyAvailableRooms()).containsExactly(d9306);

        assertThatThrownBy(() -> service.getFloorMap("D3-5", 0, "CA_2"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> service.getFloorMap("D3-5", 6, "CA_2"))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    private RoomMapService createService(
            DeskMutationRepository deskRepo,
            RoomMapCacheReader mapCacheReader,
            RoomSummaryCacheReader summaryCacheReader,
            BuildingTopologyService topologyService
    ) {
        ClassShiftRepository shiftRepo = mock(ClassShiftRepository.class);
        when(shiftRepo.findAllByOrderBySortOrderAsc()).thenReturn(SHIFTS);
        ZonedDateTime nowIct = ZonedDateTime.of(
                LocalDate.of(2026, 12, 2), LocalTime.of(10, 0), TimeConfig.HUST_ZONE
        );
        ShiftService shiftService = new ShiftService(
                new ShiftReferenceLoader(shiftRepo),
                Clock.fixed(nowIct.toInstant(), TimeConfig.HUST_ZONE)
        );
        RoomQueryService queryService = new RoomQueryService(shiftService, topologyService, summaryCacheReader);
        return new RoomMapService(
                deskRepo, shiftService, queryService, mapCacheReader, topologyService, summaryCacheReader
        );
    }
}
