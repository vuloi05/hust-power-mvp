package vn.edu.hust.powerlink.lending;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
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
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import vn.edu.hust.powerlink.admin.AdminLendingSettingsPatchRequest;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.ForbiddenCounterScopeException;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.ForbiddenWalkInException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkLendingProperties;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.security.AdminPrincipal;
import vn.edu.hust.powerlink.security.StaffPrincipal;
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
    void extendLoanEnforcesExactFiveMinuteWindowAndPolicySupportsDurationBounds() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        HttpServletRequest request = mock(HttpServletRequest.class);
        Authentication auth = mock(Authentication.class);

        when(resolver.assertStudentScope(request, auth, "20225678")).thenReturn("20225678");
        when(repository.findLendingPolicySettings()).thenReturn(
                new LendingRepository.LendingSettingsSnapshot(false, 180, 5, 5)
        );
        when(repository.lockCounterForUpdate(1L)).thenReturn(Optional.of(
                new LendingRepository.CounterLockState(1L, "D9-T1", "D9", 1, 0.0, 0.0, 4, 10, 4, 8)
        ));

        LendingService service = new LendingService(
                repository,
                counterService,
                resolver,
                FIXED_CLOCK,
                new PowerlinkLendingProperties(50, 240, 5, 5)
        );

        LendingPolicyResponse policy = service.getLendingPolicy();
        assertThat(policy.allowedDurationsMinutes()).containsExactly(30, 60, 90, 120, 180);
        assertThat(policy.defaultDurationMinutes()).isEqualTo(120);
        assertThat(policy.maxLoanDurationMinutes()).isEqualTo(180);
        assertThat(policy.extensionWindowMinutes()).isEqualTo(5);
        assertThat(policy.loanReminderMinutes()).isEqualTo(5);

        // Exactly 5:01 remaining -> 409 EXTENSION_WINDOW_NOT_OPEN.
        when(repository.lockLoanByIdForUpdate(81L)).thenReturn(Optional.of(
                new LendingRepository.LoanLockRow(
                        81L, 1L, 3L, null, "20225678", false, LoanStatus.ACTIVE,
                        FIXED_NOW.minusSeconds(600), FIXED_NOW.plusSeconds(301), null, 0, 2, null, 120
                )
        ));
        assertThatThrownBy(() -> service.extendLoan(81L, new ExtendLoanRequest("20225678", 30), request, auth))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "EXTENSION_WINDOW_NOT_OPEN");

        // Exactly 5:00 remaining -> succeeds.
        Instant exactBoundaryDueAt = FIXED_NOW.plusSeconds(300);
        when(repository.lockLoanByIdForUpdate(82L)).thenReturn(Optional.of(
                new LendingRepository.LoanLockRow(
                        82L, 1L, 3L, null, "20225678", false, LoanStatus.ACTIVE,
                        FIXED_NOW.minusSeconds(600), exactBoundaryDueAt, null, 0, 2, null, 120
                )
        ));
        LoanResponse extended = new LoanResponse(
                82L, "20225678", "D9-T1", "PL-D9-T1-01", 100, false,
                LoanStatus.ACTIVE, FIXED_NOW.minusSeconds(600), exactBoundaryDueAt.plusSeconds(1800),
                null, 1, 2, null, 120
        );
        when(repository.findLoanResponseById(82L)).thenReturn(Optional.of(extended));
        LoanResponse result = service.extendLoan(82L, new ExtendLoanRequest("20225678", 30), request, auth);
        assertThat(result.extensionCount()).isEqualTo(1);
        verify(repository).updateLoanExtended(82L, exactBoundaryDueAt.plusSeconds(1800));

        // Reject invalid requestedLoanMinutes (45 and 240 when DB max is 180).
        when(repository.findCounterById(1L)).thenReturn(Optional.of(
                counterRow(1L, "D9-T1", "D9", 1, 0.0, 0.0, 5, 10, 4, 8)
        ));
        assertThatThrownBy(() -> service.createHold(
                new CreateHoldRequest(1L, "20225678", false, 30, 45), request, auth
        ))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");
        assertThatThrownBy(() -> service.createHold(
                new CreateHoldRequest(1L, "20225678", false, 30, 240), request, auth
        ))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");
    }

    @Test
    void staffCheckoutRejectsInvalidWalkInCodeCrossCounterHoldAndExpiredHold() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);

        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        Authentication adminAuth = adminAuth();
        when(repository.findCounterIdByCode("D9-T1")).thenReturn(Optional.of(1L));

        when(repository.lockActiveHoldByQrOrPickupOrStudent(any())).thenReturn(Optional.empty());
        when(repository.lockLatestHoldByQrOrPickup(any())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("bad!", 1L, null, false), adminAuth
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
                new StaffCheckoutRequest("20225678", 2L, 55L, false), adminAuth
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "CONFLICT_WRONG_COUNTER");

        when(repository.lockHoldByIdForUpdate(eq(56L))).thenReturn(Optional.of(
                new LendingRepository.HoldRow(
                        56L, 1L, "D9-T1", "20225678", "PL-0056", "powerlink://hold/PL-0056/20225678",
                        false, 15, HoldStatus.EXPIRED, FIXED_NOW.minusSeconds(400), FIXED_NOW.minusSeconds(100)
                )
        ));
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("20225678", 1L, 56L, false), adminAuth
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "HOLD_EXPIRED");

        when(repository.lockCounterForUpdate(anyLong())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.staffRestock(999L, new StaffRestockRequest(0, 0), adminAuth))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(repository, org.mockito.Mockito.never()).restockCounter(anyLong(), eq(1), eq(1));
        verify(counterService, org.mockito.Mockito.never()).evictCountersAfterCommit();
        verify(repository, org.mockito.Mockito.never()).atomicClaimCounterForHold(anyLong(), anyBoolean());
    }

    @Test
    void normalizeCheckoutLookupClassifiesCanonicalLegacyPickupAndStudentCodes() {
        LendingService.NormalizedCheckoutLookup holdUri =
                LendingService.normalizeCheckoutLookup("  powerlink://hold/pl-0042/20235768/  ");
        assertThat(holdUri.kind()).isEqualTo(LendingService.LookupKind.HOLD_URI);
        assertThat(holdUri.pickupCode()).isEqualTo("PL-0042");
        assertThat(holdUri.studentCode()).isEqualTo("20235768");
        assertThat(holdUri.canonicalQrPayload()).isEqualTo("powerlink://hold/PL-0042/20235768");

        LendingService.NormalizedCheckoutLookup badHoldUri =
                LendingService.normalizeCheckoutLookup("powerlink://hold/PL-0042/bad!");
        assertThat(badHoldUri.kind()).isEqualTo(LendingService.LookupKind.INVALID);

        LendingService.NormalizedCheckoutLookup legacyUri =
                LendingService.normalizeCheckoutLookup("powerlink:hold:42:pl-0042");
        assertThat(legacyUri.kind()).isEqualTo(LendingService.LookupKind.LEGACY_HOLD_URI);
        assertThat(legacyUri.holdId()).isEqualTo(42L);
        assertThat(legacyUri.pickupCode()).isEqualTo("PL-0042");

        LendingService.NormalizedCheckoutLookup pickupOnly =
                LendingService.normalizeCheckoutLookup("pl-9999");
        assertThat(pickupOnly.kind()).isEqualTo(LendingService.LookupKind.PICKUP_CODE);
        assertThat(pickupOnly.pickupCode()).isEqualTo("PL-9999");

        LendingService.NormalizedCheckoutLookup studentOnly =
                LendingService.normalizeCheckoutLookup(" 20235776 ");
        assertThat(studentOnly.kind()).isEqualTo(LendingService.LookupKind.STUDENT_CODE);
        assertThat(studentOnly.studentCode()).isEqualTo("20235776");
    }

    @Test
    void staffCheckoutRejectsUnmatchedPickupCodeWithoutWalkInOrFakeAdvisoryLock() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        Authentication adminAuth = adminAuth();

        when(repository.findStudentCodeByQrOrPickup("PL-9999")).thenReturn(Optional.empty());
        when(repository.lockActiveHoldByQrOrPickupOrStudent("PL-9999")).thenReturn(Optional.empty());
        when(repository.lockLatestHoldByQrOrPickup("PL-9999")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("pl-9999", 1L, null, false), adminAuth
        ))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        verify(repository, never()).acquireStudentLendingAdvisoryLock(anyString());
        verify(repository, never()).atomicClaimCounterForHold(anyLong(), anyBoolean());
        verify(repository, never()).insertLoan(anyLong(), anyLong(), any(), anyString(), anyBoolean(),
                any(), any(), eq(2));
    }

    @Test
    void staffCheckoutResolvesRealStudentForPickupCodeCanonicalHoldLegacyHoldAndWalkIn() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        Authentication staffD9 = staffAuth("D9-T1");
        when(repository.findCounterIdByCode("D9-T1")).thenReturn(Optional.of(1L));

        LendingRepository.HoldRow hold12 = new LendingRepository.HoldRow(
                12L, 1L, "D9-T1", "20225678", "PL-0012", "powerlink://hold/PL-0012/20225678",
                false, 20, HoldStatus.HELD, FIXED_NOW.minusSeconds(30), FIXED_NOW.plusSeconds(270)
        );
        when(repository.findStudentCodeByQrOrPickup("PL-0012")).thenReturn(Optional.of("20225678"));
        when(repository.lockActiveHoldByQrOrPickupOrStudent("PL-0012")).thenReturn(Optional.of(hold12));
        when(repository.lockCounterForUpdate(1L)).thenReturn(Optional.of(
                new LendingRepository.CounterLockState(1L, "D9-T1", "D9", 1, 0.0, 0.0, 5, 10, 4, 8)
        ));
        when(repository.hasActiveOrOverdueLoan("20225678")).thenReturn(false);
        when(repository.transitionHoldStatus(12L, HoldStatus.HELD, HoldStatus.CONVERTED)).thenReturn(1);
        when(repository.lockFirstAvailableBatteryUnit(1L)).thenReturn(Optional.of(
                new LendingRepository.BatteryUnitRow(101L, 1L, "PL-D9-T1-01", 100, BatteryUnitStatus.AVAILABLE)
        ));
        when(repository.insertLoan(eq(1L), eq(101L), eq(12L), eq("20225678"), eq(false),
                eq(FIXED_NOW), eq(FIXED_NOW.plus(Duration.ofMinutes(120))), eq(2))).thenReturn(501L);
        LoanResponse expectedHoldLoan = new LoanResponse(
                501L, "20225678", "D9-T1", "PL-D9-T1-01", 100, false,
                LoanStatus.ACTIVE, FIXED_NOW, FIXED_NOW.plus(Duration.ofMinutes(120)), null, 0, 2, null
        );
        when(repository.findLoanResponseById(501L)).thenReturn(Optional.of(expectedHoldLoan));

        LoanResponse pickupResult = service.staffCheckout(
                new StaffCheckoutRequest("pl-0012", 1L, null, false), staffD9
        );
        assertThat(pickupResult.loanId()).isEqualTo(501L);
        verify(repository).acquireStudentLendingAdvisoryLock("20225678");
        verify(repository, never()).acquireStudentLendingAdvisoryLock("PL-0012");
        verify(repository, never()).acquireStudentLendingAdvisoryLock("pl-0012");

        // Canonical Hold URI with mismatched embedded studentCode is rejected with 409 INVALID_STATE_TRANSITION.
        when(repository.findStudentCodeByQrOrPickup("powerlink://hold/PL-0012/20229999"))
                .thenReturn(Optional.empty());
        when(repository.lockActiveHoldByQrOrPickupOrStudent("powerlink://hold/PL-0012/20229999"))
                .thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("powerlink://hold/PL-0012/20229999", 1L, null, false), staffD9
        ))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        // Legacy Hold URI extracts holdId=12 when requestBody.holdId() is null.
        when(repository.findStudentCodeByHoldId(12L)).thenReturn(Optional.of("20225678"));
        when(repository.lockHoldByIdForUpdate(12L)).thenReturn(Optional.of(hold12));
        LoanResponse legacyResult = service.staffCheckout(
                new StaffCheckoutRequest("POWERLINK:HOLD:12:pl-0012", 1L, null, false), staffD9
        );
        assertThat(legacyResult.loanId()).isEqualTo(501L);

        // Walk-in checkout succeeds when student is registered & active.
        when(repository.isWalkInUnregisteredCheckoutAllowed()).thenReturn(false);
        when(repository.isRegisteredActiveStudent("20235776")).thenReturn(true);
        when(repository.expireStaleHoldForStudent("20235776", FIXED_NOW)).thenReturn(Optional.empty());
        when(repository.lockActiveHoldByQrOrPickupOrStudent("20235776")).thenReturn(Optional.empty());
        when(repository.hasActiveOrOverdueLoan("20235776")).thenReturn(false);
        when(repository.atomicClaimCounterForHold(1L, false)).thenReturn(Optional.of("D9-T1"));
        when(repository.lockFirstAvailableBatteryUnit(1L)).thenReturn(Optional.of(
                new LendingRepository.BatteryUnitRow(102L, 1L, "PL-D9-T1-02", 100, BatteryUnitStatus.AVAILABLE)
        ));
        when(repository.insertLoan(eq(1L), eq(102L), eq(null), eq("20235776"), eq(false),
                eq(FIXED_NOW), eq(FIXED_NOW.plus(Duration.ofMinutes(120))), eq(2))).thenReturn(502L);
        LoanResponse walkInExpected = new LoanResponse(
                502L, "20235776", "D9-T1", "PL-D9-T1-02", 100, false,
                LoanStatus.ACTIVE, FIXED_NOW, FIXED_NOW.plus(Duration.ofMinutes(120)), null, 0, 2, null
        );
        when(repository.findLoanResponseById(502L)).thenReturn(Optional.of(walkInExpected));

        LoanResponse walkInResult = service.staffCheckout(
                new StaffCheckoutRequest("20235776", 1L, null, false), staffD9
        );
        assertThat(walkInResult.loanId()).isEqualTo(502L);
        assertThat(walkInResult.studentCode()).isEqualTo("20235776");
        verify(repository).acquireStudentLendingAdvisoryLock("20235776");
    }

    @Test
    void enforcesStaffCounterScopingWalkInFlagRestockCapAndReturnUnitLifecycle() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        LendingService service = new LendingService(
                repository,
                counterService,
                resolver,
                FIXED_CLOCK,
                new PowerlinkLendingProperties(25)
        );
        Authentication staffD9 = staffAuth("D9-T1");
        when(repository.findCounterIdByCode("D9-T1")).thenReturn(Optional.of(1L));

        // Counter mismatch for ROLE_STAFF -> 403 FORBIDDEN_COUNTER_SCOPE.
        assertThatThrownBy(() -> service.staffRestock(2L, new StaffRestockRequest(1, 0), staffD9))
                .isInstanceOf(ForbiddenCounterScopeException.class)
                .hasFieldOrPropertyWithValue("code", "FORBIDDEN_COUNTER_SCOPE");
        assertThatThrownBy(() -> service.listStaffHolds(2L, null, HoldStatus.HELD, staffD9))
                .isInstanceOf(ForbiddenCounterScopeException.class)
                .hasFieldOrPropertyWithValue("code", "FORBIDDEN_COUNTER_SCOPE");

        // Restock cap > 25 -> 400 VALIDATION_ERROR.
        assertThatThrownBy(() -> service.staffRestock(1L, new StaffRestockRequest(26, 0), staffD9))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        // Unregistered walk-in when flag is false -> 403 FORBIDDEN_WALK_IN_DISABLED.
        when(repository.expireStaleHoldForStudent("20298888", FIXED_NOW)).thenReturn(Optional.empty());
        when(repository.lockActiveHoldByQrOrPickupOrStudent("20298888")).thenReturn(Optional.empty());
        when(repository.isWalkInUnregisteredCheckoutAllowed()).thenReturn(false);
        when(repository.isRegisteredActiveStudent("20298888")).thenReturn(false);
        assertThatThrownBy(() -> service.staffCheckout(
                new StaffCheckoutRequest("20298888", 1L, null, false), staffD9
        ))
                .isInstanceOf(ForbiddenWalkInException.class)
                .hasFieldOrPropertyWithValue("code", "FORBIDDEN_WALK_IN_DISABLED");

        // Reject LOANED or MAINTENANCE on return.
        assertThatThrownBy(() -> service.staffReturn(
                10L, new StaffReturnRequest(1L, null, BatteryUnitStatus.LOANED, null), staffD9
        ))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        // Default return status -> CHARGING (20%) without incrementing available_batteries.
        when(repository.lockLoanByIdForUpdate(10L)).thenReturn(Optional.of(
                new LendingRepository.LoanLockRow(
                        10L, 1L, 101L, null, "20235768", false, LoanStatus.ACTIVE,
                        FIXED_NOW.minusSeconds(600), FIXED_NOW.plusSeconds(6000), null, 0, 2, null
                )
        ));
        when(repository.findCounterById(1L)).thenReturn(Optional.of(
                counterRow(1L, "D9-T1", "D9", 1, 0.0, 0.0, 5, 10, 4, 8)
        ));
        when(repository.findBatteryUnitCounterId(101L)).thenReturn(Optional.of(1L));
        when(repository.lockBatteryUnitsOrdered(List.of(101L))).thenReturn(List.of(
                new LendingRepository.BatteryUnitRow(101L, 1L, "PL-D9-T1-01", 100, BatteryUnitStatus.LOANED)
        ));
        when(repository.findLoanResponseById(10L)).thenReturn(Optional.of(
                new LoanResponse(
                        10L, "20235768", "D9-T1", "PL-D9-T1-01", 20, false, LoanStatus.RETURNED,
                        FIXED_NOW.minusSeconds(600), FIXED_NOW.plusSeconds(6000), FIXED_NOW, 0, 2, null
                )
        ));
        service.staffReturn(10L, new StaffReturnRequest(1L, null), staffD9);
        verify(repository).updateBatteryUnitState(101L, 1L, 20, BatteryUnitStatus.CHARGING);
        verify(repository, never()).restoreCounterStock(1L, 1, 0);
    }

    @Test
    void lookupCrossCounterLoansAcceptsOnlyExactStudentCodeOrStudentBoundHoldQr() {
        LendingRepository repository = mock(LendingRepository.class);
        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);
        LendingService service = new LendingService(repository, counterService, resolver, FIXED_CLOCK);
        Authentication staffD9 = staffAuth("D9-T1");

        assertThatThrownBy(() -> service.lookupCrossCounterLoans(null, null, staffD9))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");
        assertThatThrownBy(() -> service.lookupCrossCounterLoans(
                "20215432", "powerlink://hold/PL-0001/20215432", staffD9))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        List<String> rejectedLoanQrs = List.of(
                "   ",
                "bad-qr",
                "PL-0042",
                "pl-0042",
                "powerlink:hold:42:PL-0042",
                "powerlink:hold:PL-0042",
                "42",
                "PL-D9-T1-01",
                "powerlink://hold/PL-0042/bad!",
                "powerlink://hold/PL-0042/abcd",
                "powerlink://hold/PL-0042/2021%25",
                "powerlink://hold/PL-0042/20215432/" + "a".repeat(140)
        );
        for (String invalidQr : rejectedLoanQrs) {
            assertThatThrownBy(() -> service.lookupCrossCounterLoans(null, invalidQr, staffD9))
                    .isInstanceOf(BadRequestException.class)
                    .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");
        }
        assertThatThrownBy(() -> service.lookupCrossCounterLoans("   ", null, staffD9))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");
        verify(repository, never()).lookupCrossCounterActiveLoansByHoldQr(anyString(), anyString(), anyString());

        StaffLoanLookupView tcLoan = new StaffLoanLookupView(
                42L, "20215432", 2L, "TC-T1", "PL-TC-T1-07", LoanStatus.ACTIVE,
                FIXED_NOW.minusSeconds(600), FIXED_NOW.plusSeconds(6600), false
        );
        when(repository.lookupCrossCounterActiveLoansByStudentCode("20215432")).thenReturn(List.of(tcLoan));
        when(repository.lookupCrossCounterActiveLoansByHoldQr(
                "powerlink://hold/PL-0042/20215432", "PL-0042", "20215432"
        )).thenReturn(List.of(tcLoan));

        assertThat(service.lookupCrossCounterLoans("20215432", null, staffD9)).containsExactly(tcLoan);
        assertThat(service.lookupCrossCounterLoans("20215432", "   ", staffD9)).containsExactly(tcLoan);
        assertThat(service.lookupCrossCounterLoans(null, "powerlink://hold/pl-0042/20215432/", staffD9))
                .containsExactly(tcLoan);
        assertThat(service.lookupCrossCounterLoans("   ", "  powerlink://hold/pl-0042/20215432/  ", staffD9))
                .containsExactly(tcLoan);
    }

    @Test
    void enforcesMultipleOfThirtyInvariantForPropertiesClampAndAdminPatch() {
        PowerlinkLendingProperties nonMultipleProps = new PowerlinkLendingProperties(50, 100, 5, 5);
        assertThat(nonMultipleProps.maxLoanDurationMinutes()).isEqualTo(90);

        PowerlinkLendingProperties outOfRangeProps = new PowerlinkLendingProperties(50, 45, 5, 5);
        assertThat(outOfRangeProps.maxLoanDurationMinutes())
                .isEqualTo(PowerlinkLendingProperties.DEFAULT_MAX_LOAN_DURATION_MINUTES);

        assertThat(LendingService.effectiveMaxLoanDurationMinutes(100, 240)).isEqualTo(90);
        assertThat(LendingService.effectiveMaxLoanDurationMinutes(240, 45)).isEqualTo(30);
        assertThat(LendingService.effectiveMaxLoanDurationMinutes(15, 240)).isEqualTo(30);
        assertThat(LendingService.clampHoldDuration(120, 100)).isEqualTo(90);
        assertThat(LendingService.clampHoldDuration(75, 240)).isEqualTo(60);
        assertThat(LendingService.clampHoldDuration(0, 100)).isEqualTo(90);
        assertThat(LendingService.clampHoldDuration(120, 45)).isEqualTo(30);

        CounterService counterService = mock(CounterService.class);
        StudentIdentityResolver resolver = mock(StudentIdentityResolver.class);

        PowerlinkLendingProperties defaultProps = new PowerlinkLendingProperties();
        assertThat(defaultProps.maxLoanDurationMinutes()).isEqualTo(120);

        LendingRepository defaultRepo = mock(LendingRepository.class);
        when(defaultRepo.findLendingPolicySettings()).thenReturn(
                new LendingRepository.LendingSettingsSnapshot(false, 120, 5, 5)
        );
        LendingService defaultService = new LendingService(
                defaultRepo,
                counterService,
                resolver,
                FIXED_CLOCK,
                defaultProps
        );
        LendingPolicyResponse defaultPolicy = defaultService.getLendingPolicy();
        assertThat(defaultPolicy.allowedDurationsMinutes()).containsExactly(30, 60, 90, 120);
        assertThat(defaultPolicy.defaultDurationMinutes()).isEqualTo(120);
        assertThat(defaultPolicy.maxLoanDurationMinutes()).isEqualTo(120);

        LendingRepository repository = mock(LendingRepository.class);
        when(repository.findLendingPolicySettings()).thenReturn(
                new LendingRepository.LendingSettingsSnapshot(false, 100, 5, 5)
        );
        LendingService service = new LendingService(
                repository,
                counterService,
                resolver,
                FIXED_CLOCK,
                new PowerlinkLendingProperties()
        );
        LendingPolicyResponse policy = service.getLendingPolicy();
        assertThat(policy.maxLoanDurationMinutes()).isEqualTo(90);
        assertThat(policy.defaultDurationMinutes()).isEqualTo(90);
        assertThat(policy.allowedDurationsMinutes()).containsExactly(30, 60, 90);

        Set<ConstraintViolation<AdminLendingSettingsPatchRequest>> invalidStep =
                validateAdminPatch(new AdminLendingSettingsPatchRequest(null, 100, null, null));
        assertThat(invalidStep).hasSize(1);
        assertThat(invalidStep.iterator().next().getPropertyPath().toString())
                .isEqualTo("maxLoanDurationMinutes");
        assertThat(validateAdminPatch(new AdminLendingSettingsPatchRequest(null, 150, null, null))).isEmpty();
    }

    private static Set<ConstraintViolation<AdminLendingSettingsPatchRequest>> validateAdminPatch(
            AdminLendingSettingsPatchRequest request
    ) {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            return factory.getValidator().validate(request);
        }
    }

    private static Authentication staffAuth(String counterCode) {
        return new UsernamePasswordAuthenticationToken(
                new StaffPrincipal("staff_d9", "ROLE_STAFF", counterCode),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_STAFF"))
        );
    }

    private static Authentication adminAuth() {
        return new UsernamePasswordAuthenticationToken(
                new AdminPrincipal("admin_hust", "ROLE_ADMIN", "Admin"),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))
        );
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
