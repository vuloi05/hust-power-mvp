package vn.edu.hust.powerlink.scheduler;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.lending.LendingRepository;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.outlet.DeskStatus;

class SweeperUnitTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-02T03:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, TimeConfig.HUST_ZONE);

    @Test
    void holdExpirySweeperSkipsCacheClearWhenIdleAndRestoresOrderedCountersWhenProcessed() {
        LendingRepository lendingRepository = mock(LendingRepository.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache countersCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.COUNTERS)).thenReturn(countersCache);

        TransactionTemplate txTemplate = new TransactionTemplate(mock(PlatformTransactionManager.class));
        PowerlinkSchedulerProperties props = new PowerlinkSchedulerProperties(true, 10, 15_000L, 30_000L, 30_000L);
        HoldExpirySweeper sweeper = new HoldExpirySweeper(
                lendingRepository,
                txTemplate,
                cacheManager,
                props,
                FIXED_CLOCK
        );

        when(lendingRepository.claimExpiredHolds(FIXED_NOW, 10)).thenReturn(List.of());
        assertThat(sweeper.sweepOnce()).isZero();
        verify(countersCache, never()).clear();

        List<LendingRepository.ExpiredHoldCandidate> batch = List.of(
                new LendingRepository.ExpiredHoldCandidate(101L, 3L, true),
                new LendingRepository.ExpiredHoldCandidate(102L, 1L, false),
                new LendingRepository.ExpiredHoldCandidate(103L, 3L, false)
        );
        when(lendingRepository.claimExpiredHolds(FIXED_NOW, 10)).thenReturn(batch);
        when(lendingRepository.markHoldsExpired(List.of(101L, 102L, 103L))).thenReturn(3);

        assertThat(sweeper.sweepOnce()).isEqualTo(3);

        InOrder order = inOrder(lendingRepository, countersCache);
        order.verify(lendingRepository).lockCountersByIdsOrdered(List.of(1L, 3L));
        order.verify(lendingRepository).restoreCounterStock(1L, 1, 0);
        order.verify(lendingRepository).restoreCounterStock(3L, 2, 1);
        order.verify(countersCache).clear();
    }

    @Test
    void overdueLoanSweeperMarksExpiredActiveLoansAndStopsWhenBatchPartial() {
        LendingRepository lendingRepository = mock(LendingRepository.class);
        TransactionTemplate txTemplate = new TransactionTemplate(mock(PlatformTransactionManager.class));
        PowerlinkSchedulerProperties props = new PowerlinkSchedulerProperties(true, 2, 15_000L, 30_000L, 30_000L);
        OverdueLoanSweeper sweeper = new OverdueLoanSweeper(lendingRepository, txTemplate, props, FIXED_CLOCK);

        when(lendingRepository.claimOverdueLoans(FIXED_NOW, 2))
                .thenReturn(List.of(11L, 12L))
                .thenReturn(List.of(13L));
        when(lendingRepository.markLoansOverdue(List.of(11L, 12L))).thenReturn(2);
        when(lendingRepository.markLoansOverdue(List.of(13L))).thenReturn(1);

        assertThat(sweeper.sweepOnce()).isEqualTo(3);
    }

    @Test
    void deskAutoResetSweeperPreservesMaintenanceDesksAndEvictsBothCachesOnlyWhenProcessed() {
        DeskSweeperRepository sweeperRepository = mock(DeskSweeperRepository.class);
        DeskMutationRepository deskMutationRepository = mock(DeskMutationRepository.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        TransactionTemplate txTemplate = new TransactionTemplate(mock(PlatformTransactionManager.class));
        PowerlinkSchedulerProperties props = new PowerlinkSchedulerProperties(true, 10, 15_000L, 30_000L, 30_000L);
        DeskAutoResetSweeper sweeper = new DeskAutoResetSweeper(
                sweeperRepository,
                deskMutationRepository,
                txTemplate,
                cacheManager,
                props,
                FIXED_CLOCK
        );

        when(sweeperRepository.claimExpiredDeskSessions(FIXED_NOW, 10)).thenReturn(List.of());
        assertThat(sweeper.sweepOnce()).isZero();
        verify(buildingsCache, never()).clear();
        verify(roomsCache, never()).clear();

        List<DeskSweeperRepository.ExpiredDeskSessionCandidate> candidates = List.of(
                new DeskSweeperRepository.ExpiredDeskSessionCandidate(201L, 10L, 1, true, DeskStatus.IN_USE),
                new DeskSweeperRepository.ExpiredDeskSessionCandidate(202L, 20L, 1, true, DeskStatus.MAINTENANCE)
        );
        when(sweeperRepository.claimExpiredDeskSessions(FIXED_NOW, 10)).thenReturn(candidates);
        when(sweeperRepository.markSessionsAutoReset(List.of(201L, 202L), FIXED_NOW)).thenReturn(2);
        when(deskMutationRepository.releaseInUseOutletPorts(10L, 1)).thenReturn(List.of(500L));

        assertThat(sweeper.sweepOnce()).isEqualTo(2);

        verify(deskMutationRepository).releaseInUseOutletPorts(10L, 1);
        verify(deskMutationRepository).restoreDeskPorts(10L, 1, FIXED_NOW);
        verify(deskMutationRepository, never()).releaseInUseOutletPorts(eq(20L), anyInt());
        verify(deskMutationRepository, never()).restoreDeskPorts(eq(20L), anyInt(), eq(FIXED_NOW));
        verify(buildingsCache).clear();
        verify(roomsCache).clear();
        verify(sweeperRepository).markSessionsAutoReset(anyList(), eq(FIXED_NOW));
    }

    @Test
    void sweepersEvictCachesInFinallyEvenWhenLaterBatchThrowsException() {
        LendingRepository lendingRepository = mock(LendingRepository.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache countersCache = mock(Cache.class);
        Cache buildingsCache = mock(Cache.class);
        Cache roomsCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.COUNTERS)).thenReturn(countersCache);
        when(cacheManager.getCache(CacheNames.BUILDINGS)).thenReturn(buildingsCache);
        when(cacheManager.getCache(CacheNames.ROOMS)).thenReturn(roomsCache);

        TransactionTemplate txTemplate = new TransactionTemplate(mock(PlatformTransactionManager.class));
        PowerlinkSchedulerProperties props = new PowerlinkSchedulerProperties(true, 1, 15_000L, 30_000L, 30_000L);

        HoldExpirySweeper holdSweeper = new HoldExpirySweeper(
                lendingRepository, txTemplate, cacheManager, props, FIXED_CLOCK);
        when(lendingRepository.claimExpiredHolds(FIXED_NOW, 1))
                .thenReturn(List.of(new LendingRepository.ExpiredHoldCandidate(1L, 1L, false)))
                .thenThrow(new IllegalStateException("Batch 2 DB error"));
        when(lendingRepository.markHoldsExpired(List.of(1L))).thenReturn(1);

        assertThatThrownBy(holdSweeper::sweepOnce).isInstanceOf(IllegalStateException.class);
        verify(countersCache).clear();

        DeskSweeperRepository sweeperRepository = mock(DeskSweeperRepository.class);
        DeskMutationRepository deskMutationRepository = mock(DeskMutationRepository.class);
        DeskAutoResetSweeper deskSweeper = new DeskAutoResetSweeper(
                sweeperRepository, deskMutationRepository, txTemplate, cacheManager, props, FIXED_CLOCK);
        when(sweeperRepository.claimExpiredDeskSessions(FIXED_NOW, 1))
                .thenReturn(List.of(new DeskSweeperRepository.ExpiredDeskSessionCandidate(
                        2L, 10L, 1, true, DeskStatus.IN_USE)))
                .thenThrow(new IllegalStateException("Batch 2 DB error"));
        when(sweeperRepository.markSessionsAutoReset(List.of(2L), FIXED_NOW)).thenReturn(1);
        when(deskMutationRepository.releaseInUseOutletPorts(10L, 1)).thenReturn(List.of(500L));

        assertThatThrownBy(deskSweeper::sweepOnce).isInstanceOf(IllegalStateException.class);
        verify(buildingsCache).clear();
        verify(roomsCache).clear();
    }
}
