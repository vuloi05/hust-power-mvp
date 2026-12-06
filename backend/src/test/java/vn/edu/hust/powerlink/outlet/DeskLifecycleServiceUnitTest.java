package vn.edu.hust.powerlink.outlet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.topology.RoomSummaryResponse;
import vn.edu.hust.powerlink.topology.ShiftService;

class DeskLifecycleServiceUnitTest {

    @AfterEach
    void clearTransactionSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void masksStudentCodesPredictablyWithoutLeakingFullId() {
        assertThat(RoomMapService.maskStudentCode("20225678")).isEqualTo("2022****");
        assertThat(RoomMapService.maskStudentCode("DEMO_QR_01")).isEqualTo("DEMO****");
        assertThat(RoomMapService.maskStudentCode("AB")).isEqualTo("AB****");
        assertThat(RoomMapService.maskStudentCode("   ")).isNull();
        assertThat(RoomMapService.maskStudentCode(null)).isNull();
    }

    @Test
    void computesAutoResetAtAcrossActiveMiddayAndOvernightWindows() {
        LocalDate date = LocalDate.of(2026, 12, 2);

        ZonedDateTime morning = ZonedDateTime.of(date, LocalTime.of(8, 10), TimeConfig.HUST_ZONE);
        Instant morningReset = DeskLifecycleService.computeAutoResetAt(morning, LocalTime.of(9, 15));
        assertThat(morningReset).isEqualTo(
                ZonedDateTime.of(date, LocalTime.of(9, 15), TimeConfig.HUST_ZONE).toInstant()
        );

        ZonedDateTime overnight = ZonedDateTime.of(date, LocalTime.of(22, 15), TimeConfig.HUST_ZONE);
        Instant overnightReset = DeskLifecycleService.computeAutoResetAt(overnight, LocalTime.of(9, 15));
        assertThat(overnightReset).isEqualTo(
                ZonedDateTime.of(date.plusDays(1), LocalTime.of(9, 15), TimeConfig.HUST_ZONE).toInstant()
        );

        ZonedDateTime preDawn = ZonedDateTime.of(date, LocalTime.of(5, 30), TimeConfig.HUST_ZONE);
        Instant preDawnReset = DeskLifecycleService.computeAutoResetAt(preDawn, LocalTime.of(9, 15));
        assertThat(preDawnReset).isEqualTo(
                ZonedDateTime.of(date, LocalTime.of(9, 15), TimeConfig.HUST_ZONE).toInstant()
        );
    }

    @Test
    void ranksNearbyRoomsWithinSameBuildingByFloorDeltaThenFreePorts() {
        List<DeskMutationRepository.NearbyRoomCandidate> candidates = List.of(
                candidate("D9-302", "D9", 3, 18.0, 10.0, 10),
                candidate("TQB-501", "TQB", 5, -2.0, 14.0, 21),
                candidate("TQB-201", "TQB", 2, -2.0, 14.0, 30),
                candidate("TQB-301", "TQB", 3, -2.0, 14.0, 18),
                candidate("TQB-402", "TQB", 4, -2.0, 14.0, 20),
                candidate("D4-302", "D4", 3, -36.0, -18.0, 6),
                candidate("TC-204", "TC", 2, 38.0, 44.0, 6)
        );

        List<RoomSummaryResponse> ranked = RoomMapService.rankNearbyAvailableRooms(
                "TQB", 4, -2.0, 14.0, candidates
        );

        assertThat(ranked).extracting(room -> room.code())
                .containsExactly("TQB-402", "TQB-501", "TQB-301", "TQB-201");
    }

    @Test
    void preservesNoOutletAndZeroFreePortsWhenReportingCenterDesk() {
        DeskMutationRepository repository = mock(DeskMutationRepository.class);
        ShiftService shiftService = mock(ShiftService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Instant fixedNow = Instant.parse("2026-12-02T01:00:00Z");
        Clock fixedClock = Clock.fixed(fixedNow, TimeConfig.HUST_ZONE);

        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);
        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.lockDeskForUpdate(99L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskLockState(
                        99L, "D9-306", "B1", false, DeskStatus.NO_OUTLET, 0, 0
                )
        ));
        when(repository.findDeskById(99L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskRow(
                        99L, 1L, "B1", 1.0, 1.0, 0.0,
                        DeskZone.CENTER_NO_OUTLET, false, DeskStatus.NO_OUTLET, 0, 0, false, fixedNow
                )
        ));
        when(repository.findPortsByDeskId(99L)).thenReturn(List.of());
        when(repository.findActiveHolderByDeskId(99L)).thenReturn(Optional.empty());

        DeskLifecycleService service =
                new DeskLifecycleService(repository, shiftService, resolver, cacheManager, fixedClock);
        DeskReportRequest body = new DeskReportRequest("20225678", ReportableDeskStatus.AVAILABLE, "no socket");

        DeskNodeDto result = service.report(99L, body, request, auth);

        assertThat(result.status()).isEqualTo(DeskStatus.NO_OUTLET);
        assertThat(result.freePorts()).isZero();
        assertThat(result.hasOutlet()).isFalse();
        assertThat(result.extensionCordRecommended()).isTrue();
        assertThat(result.lastVerifiedAt()).isEqualTo(fixedNow);
        verify(repository).lockDeskForUpdate(99L);
        verify(repository, never()).applyReportState(anyLong(), any(), any());
        verify(repository).touchDeskLastVerifiedAt(99L, fixedNow);
        verify(repository).insertDeskReport(
                99L, "20225678", ReportableDeskStatus.AVAILABLE, "no socket", fixedNow, fixedNow.plusSeconds(3600L)
        );
    }

    @Test
    void evictsTopologyCachesOnlyAfterTransactionCommit() {
        DeskMutationRepository repository = mock(DeskMutationRepository.class);
        ShiftService shiftService = mock(ShiftService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        Instant fixedNow = Instant.parse("2026-12-02T01:00:00Z");
        Clock fixedClock = Clock.fixed(fixedNow, TimeConfig.HUST_ZONE);
        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);
        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.lockDeskForUpdate(99L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskLockState(
                        99L, "D9-306", "B1", false, DeskStatus.NO_OUTLET, 0, 0
                )
        ));
        when(repository.findDeskById(99L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskRow(
                        99L, 1L, "B1", 1.0, 1.0, 0.0,
                        DeskZone.CENTER_NO_OUTLET, false, DeskStatus.NO_OUTLET, 0, 0, false, fixedNow
                )
        ));
        when(repository.findPortsByDeskId(99L)).thenReturn(List.of());
        when(repository.findActiveHolderByDeskId(99L)).thenReturn(Optional.empty());

        DeskLifecycleService service =
                new DeskLifecycleService(repository, shiftService, resolver, cacheManager, fixedClock);

        TransactionSynchronizationManager.initSynchronization();
        service.report(99L, new DeskReportRequest("20225678", ReportableDeskStatus.AVAILABLE, null), request, auth);

        // Must NOT clear caches before commit.
        verify(buildingsCache, never()).clear();
        verify(roomsCache, never()).clear();

        TransactionSynchronizationManager.getSynchronizations()
                .forEach(sync -> sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
        verify(buildingsCache, never()).clear();
        verify(roomsCache, never()).clear();

        TransactionSynchronizationManager.getSynchronizations()
                .forEach(sync -> sync.afterCommit());
        verify(buildingsCache).clear();
        verify(roomsCache).clear();
    }

    @Test
    void enforcesSingleOpenReportDedupConsensusThresholdAndPermanentMaintenanceSafety() {
        DeskMutationRepository repository = mock(DeskMutationRepository.class);
        ShiftService shiftService = mock(ShiftService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Instant fixedNow = Instant.parse("2026-12-02T04:30:00Z"); // 11:30 ICT
        Clock fixedClock = Clock.fixed(fixedNow, TimeConfig.HUST_ZONE);

        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);
        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.lockDeskForUpdate(10L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskLockState(
                        10L, "D9-501", "A1", true, DeskStatus.AVAILABLE, 2, 2, null
                )
        ));
        when(repository.findActiveHolderByDeskId(10L)).thenReturn(Optional.empty());
        when(repository.findOpenReportByDeskAndStudent(10L, "20225678")).thenReturn(Optional.empty());
        when(repository.countRecentDistinctOpenReporters(
                10L, ReportableDeskStatus.IN_USE, fixedNow.minusSeconds(3600L), fixedNow))
                .thenReturn(1)
                .thenReturn(2);
        when(shiftService.findActiveShiftEnd(fixedNow)).thenReturn(Optional.of(LocalTime.of(11, 50)));
        when(repository.findDeskById(10L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskRow(
                        10L, 1L, "A1", 1.0, 1.0, 0.0,
                        DeskZone.WALL_OUTLET, true, DeskStatus.AVAILABLE, 2, 2, false, fixedNow
                )
        ));
        when(repository.findPortsByDeskId(10L)).thenReturn(List.of());

        DeskLifecycleService service =
                new DeskLifecycleService(repository, shiftService, resolver, cacheManager, fixedClock);

        // 1st distinct report does not trigger crowd override.
        service.report(10L, new DeskReportRequest("20225678", ReportableDeskStatus.IN_USE, "busy"), request, auth);
        verify(repository, never()).applyCrowdOverrideState(anyLong(), any(), any(), any());

        // 2nd distinct report hits threshold=2 -> IN_USE capped at 11:50 ICT (20m < 45m).
        when(resolver.assertStudentScope(request, auth, "20235768")).thenReturn("20235768");
        when(repository.findOpenReportByDeskAndStudent(10L, "20235768")).thenReturn(Optional.empty());
        service.report(10L, new DeskReportRequest("20235768", ReportableDeskStatus.IN_USE, "busy"), request, auth);
        Instant cappedExpiry = fixedNow.plusSeconds(20 * 60L);
        verify(repository).applyCrowdOverrideState(10L, ReportableDeskStatus.IN_USE, fixedNow, cappedExpiry);

        // Duplicate same-status OPEN report by same student throws 409.
        when(repository.findOpenReportByDeskAndStudent(10L, "20225678")).thenReturn(
                Optional.of(new DeskMutationRepository.OpenReportRow(55L, ReportableDeskStatus.IN_USE))
        );
        assertThatThrownBy(() -> service.report(
                10L, new DeskReportRequest("20225678", ReportableDeskStatus.IN_USE, "dup"), request, auth
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        // Different-status report by same student supersedes old OPEN report and frees crowd override.
        when(repository.lockDeskForUpdate(10L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskLockState(
                        10L, "D9-501", "A1", true, DeskStatus.IN_USE, 2, 0, "IN_USE"
                )
        ));
        when(repository.countRecentDistinctOpenReporters(
                10L, ReportableDeskStatus.IN_USE, fixedNow.minusSeconds(3600L), fixedNow))
                .thenReturn(1);
        when(repository.countRecentDistinctOpenReporters(
                10L, ReportableDeskStatus.AVAILABLE, fixedNow.minusSeconds(3600L), fixedNow))
                .thenReturn(1);
        service.report(10L, new DeskReportRequest("20225678", ReportableDeskStatus.AVAILABLE, "free"), request, auth);
        verify(repository).supersedeOpenReport(55L, fixedNow);
        verify(repository).clearCrowdOverrideToAvailable(10L, fixedNow);
    }

    @Test
    void allowsReReportingAfterStaleMaintenanceReportIsDeactivatedInline() {
        DeskMutationRepository repository = mock(DeskMutationRepository.class);
        ShiftService shiftService = mock(ShiftService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Instant fixedNow = Instant.parse("2026-12-02T04:30:00Z");
        Clock fixedClock = Clock.fixed(fixedNow, TimeConfig.HUST_ZONE);

        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);
        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.lockDeskForUpdate(10L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskLockState(
                        10L, "D9-501", "A1", true, DeskStatus.MAINTENANCE, 2, 0, "MAINTENANCE"
                )
        ));
        when(repository.findActiveHolderByDeskId(10L)).thenReturn(Optional.empty());
        when(repository.expireStaleOpenReportsForDeskAndStudent(
                10L, "20225678", fixedNow, fixedNow.minusSeconds(3600L)))
                .thenReturn(1);
        when(repository.findOpenReportByDeskAndStudent(10L, "20225678")).thenReturn(Optional.empty());
        when(repository.countRecentDistinctOpenReporters(
                10L, ReportableDeskStatus.MAINTENANCE, fixedNow.minusSeconds(3600L), fixedNow))
                .thenReturn(1)
                .thenReturn(2);
        when(repository.findDeskById(10L)).thenReturn(Optional.of(
                new DeskMutationRepository.DeskRow(
                        10L, 1L, "A1", 1.0, 1.0, 0.0,
                        DeskZone.WALL_OUTLET, true, DeskStatus.MAINTENANCE, 2, 0, false, fixedNow
                )
        ));
        when(repository.findPortsByDeskId(10L)).thenReturn(List.of());

        DeskLifecycleService service =
                new DeskLifecycleService(repository, shiftService, resolver, cacheManager, fixedClock);
        service.report(10L, new DeskReportRequest("20225678", ReportableDeskStatus.MAINTENANCE, "still broken"),
                request, auth);

        verify(repository).clearCrowdOverrideToAvailable(10L, fixedNow);
        verify(repository).insertDeskReport(
                10L, "20225678", ReportableDeskStatus.MAINTENANCE, "still broken", fixedNow,
                fixedNow.plusSeconds(3600L)
        );
    }

    private static DeskMutationRepository.NearbyRoomCandidate candidate(
            String code,
            String buildingCode,
            int floor,
            double mapX,
            double mapZ,
            int freePorts
    ) {
        return new DeskMutationRepository.NearbyRoomCandidate(
                new RoomSummaryResponse(
                        code, code, code, code, buildingCode, floor,
                        "LIBRARY_STUDY", 48, 4.0, 4.0, "QUIET", true,
                        freePorts, freePorts, 4, 8, 4, List.of(OutletType.TWO_PIN)
                ),
                mapX,
                mapZ
        );
    }
}
