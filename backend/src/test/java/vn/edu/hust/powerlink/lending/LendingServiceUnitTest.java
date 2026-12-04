package vn.edu.hust.powerlink.lending;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.security.core.Authentication;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;

class LendingServiceUnitTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-02T02:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, TimeConfig.HUST_ZONE);

    @Test
    void validatesExtendMinutesAndRestockBounds() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            Validator validator = factory.getValidator();

            Set<ConstraintViolation<ExtendLoanRequest>> badExtend = validator.validate(
                    new ExtendLoanRequest("20225678", 45)
            );
            assertThat(badExtend).hasSize(1);
            assertThat(badExtend.iterator().next().getPropertyPath().toString()).isEqualTo("extendMinutes");

            assertThat(validator.validate(new ExtendLoanRequest("20225678", 30))).isEmpty();
            assertThat(validator.validate(new ExtendLoanRequest("20225678", 60))).isEmpty();

            assertThat(validator.validate(new StaffRestockRequest(0, 0))).isEmpty();
            Set<ConstraintViolation<StaffRestockRequest>> badRestock = validator.validate(
                    new StaffRestockRequest(-1, -2)
            );
            assertThat(badRestock).hasSize(2);
        }
    }

    @Test
    void counterServicePopulatesNearestAlternativeOnlyWhenOutOfStockAndEvictsCache() {
        CounterCacheReader cacheReader = mock(CounterCacheReader.class);
        LendingRepository repository = mock(LendingRepository.class);
        CacheManager cacheManager = mock(CacheManager.class);
        Cache countersCache = mock(Cache.class);
        when(cacheManager.getCache(CacheNames.COUNTERS)).thenReturn(countersCache);

        LendingRepository.CounterRow tqbT4 = counterRow(5L, "TQB-T4", "TQB", 4, -2.0, 14.0, 0, 10, 3, 8);
        LendingRepository.CounterRow tqbT3 = counterRow(4L, "TQB-T3", "TQB", 3, -2.0, 14.0, 7, 10, 5, 8);
        LendingRepository.CounterRow d9T1 = counterRow(1L, "D9-T1", "D9", 1, 18.0, 10.0, 6, 10, 5, 8);
        when(cacheReader.loadAllCountersCached()).thenReturn(List.of(d9T1, tqbT3, tqbT4));

        CounterService service = new CounterService(cacheReader, repository, cacheManager);
        List<CounterSummaryResponse> tqbCounters = service.getCounters("TQB");

        assertThat(tqbCounters).hasSize(2);
        CounterSummaryResponse summaryT3 = tqbCounters.stream()
                .filter(c -> "TQB-T3".equals(c.code()))
                .findFirst()
                .orElseThrow();
        CounterSummaryResponse summaryT4 = tqbCounters.stream()
                .filter(c -> "TQB-T4".equals(c.code()))
                .findFirst()
                .orElseThrow();

        assertThat(summaryT3.nearestAvailableCounter()).isNull();
        assertThat(summaryT4.nearestAvailableCounter()).isNotNull();
        assertThat(summaryT4.nearestAvailableCounter().counterCode()).isEqualTo("TQB-T3");

        service.evictCountersAfterCommit();
        verify(countersCache).clear();
    }

    @Test
    void createHoldComputesFiveMinuteExpiryAndRejectsOutOfStockWithLocalizedNullMessage() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);

        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.findCounterById(1L))
                .thenReturn(Optional.of(counterRow(1L, "D9-T1", "D9", 1, 18.0, 10.0, 5, 10, 4, 8)));
        when(repository.hasActiveHold("20225678")).thenReturn(false);
        when(repository.hasActiveOrOverdueLoan("20225678")).thenReturn(false);
        when(repository.atomicClaimCounterForHold(1L, true)).thenReturn(Optional.of("D9-T1"));
        when(repository.nextHoldId()).thenReturn(12L);

        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        HoldResponse response = service.createHold(
                new CreateHoldRequest(1L, "20225678", true, 15),
                request,
                auth
        );

        assertThat(response.holdId()).isEqualTo(12L);
        assertThat(response.pickupCode()).isEqualTo("PL-0012");
        assertThat(response.qrPayload()).isEqualTo("powerlink://hold/PL-0012/20225678");
        assertThat(response.heldAt()).isEqualTo(FIXED_NOW);
        assertThat(response.expiresAt()).isEqualTo(FIXED_NOW.plus(Duration.ofMinutes(5)));
        verify(counterService).evictCountersAfterCommit();

        when(repository.findCounterById(5L))
                .thenReturn(Optional.of(counterRow(5L, "TQB-T4", "TQB", 4, -2.0, 14.0, 0, 10, 3, 8)));
        when(repository.atomicClaimCounterForHold(5L, false)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.createHold(
                new CreateHoldRequest(5L, "20225678", false, 20),
                request,
                auth
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "OUT_OF_STOCK")
                .hasMessage(null);
    }

    @Test
    void cancelHoldAndExtendLoanEnforceOwnershipExpiryAndLimits() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);

        when(resolver.resolveCallerStudentCode(request, auth)).thenReturn("20225678");
        when(repository.lockHoldByIdForUpdate(10L)).thenReturn(Optional.of(
                new LendingRepository.HoldRow(
                        10L, 1L, "D9-T1", "20229999", "PL-0010", "qr",
                        false, 20, HoldStatus.HELD, FIXED_NOW.minusSeconds(60), FIXED_NOW.plusSeconds(120)
                )
        ));

        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        assertThatThrownBy(() -> service.cancelHold(10L, null, request, auth))
                .isInstanceOf(ForbiddenScopeException.class)
                .hasFieldOrPropertyWithValue("code", "FORBIDDEN_STUDENT_SCOPE");

        when(repository.lockHoldByIdForUpdate(11L)).thenReturn(Optional.of(
                new LendingRepository.HoldRow(
                        11L, 1L, "D9-T1", "20225678", "PL-0011", "qr",
                        false, 20, HoldStatus.HELD, FIXED_NOW.minusSeconds(400), FIXED_NOW
                )
        ));
        assertThatThrownBy(() -> service.cancelHold(11L, null, request, auth))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "HOLD_EXPIRED");

        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.lockLoanByIdForUpdate(77L)).thenReturn(Optional.of(
                new LendingRepository.LoanLockRow(
                        77L, 1L, 3L, null, "20225678", false, LoanStatus.ACTIVE,
                        FIXED_NOW.minusSeconds(1800), FIXED_NOW.plusSeconds(3600), null, 2, 2, null
                )
        ));
        assertThatThrownBy(() -> service.extendLoan(
                77L,
                new ExtendLoanRequest("20225678", 30),
                request,
                auth
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        when(repository.lockLoanByIdForUpdate(999L)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.extendLoan(
                999L,
                new ExtendLoanRequest("20225678", 30),
                request,
                auth
        )).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void staffCheckoutRejectsInvalidWalkInCodeCrossCounterHoldAndExpiredHold() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);

        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);

        when(repository.lockActiveHoldByQrOrPickupOrStudent(any())).thenReturn(Optional.empty());
        when(repository.lockLatestHoldByQrOrPickup(any())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("bad!", 1L, null, false)
        ))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        when(repository.lockHoldByIdForUpdate(55L)).thenReturn(Optional.of(
                new LendingRepository.HoldRow(
                        55L, 1L, "D9-T1", "20225678", "PL-0055", "powerlink://hold/PL-0055/20225678",
                        false, 15, HoldStatus.HELD, FIXED_NOW.minusSeconds(30), FIXED_NOW.plusSeconds(270)
                )
        ));
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("20225678", 2L, 55L, false)
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        when(repository.lockHoldByIdForUpdate(eq(56L))).thenReturn(Optional.of(
                new LendingRepository.HoldRow(
                        56L, 1L, "D9-T1", "20225678", "PL-0056", "powerlink://hold/PL-0056/20225678",
                        false, 15, HoldStatus.EXPIRED, FIXED_NOW.minusSeconds(400), FIXED_NOW.minusSeconds(100)
                )
        ));
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("20225678", 1L, 56L, false)
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "HOLD_EXPIRED");

        when(repository.lockCounterForUpdate(anyLong())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.staffRestock(999L, new StaffRestockRequest(0, 0)))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(repository, org.mockito.Mockito.never()).restockCounter(anyLong(), eq(1), eq(1));
        verify(counterService, org.mockito.Mockito.never()).evictCountersAfterCommit();
        verify(repository, org.mockito.Mockito.never()).atomicClaimCounterForHold(anyLong(), anyBoolean());
    }

    private static LendingRepository.CounterRow counterRow(
            long id,
            String code,
            String buildingCode,
            int floorNumber,
            double mapX,
            double mapZ,
            int availBat,
            int totalBat,
            int availCord,
            int totalCord
    ) {
        return new LendingRepository.CounterRow(
                id,
                code,
                buildingCode,
                floorNumber,
                mapX,
                mapZ,
                code + " VI",
                code + " EN",
                code + " JA",
                availBat,
                totalBat,
                availCord,
                totalCord,
                new CounterSpecDto(100, "2x USB-C PD + 1x USB-A", "Type-C", true, "180W advisory")
        );
    }
}
