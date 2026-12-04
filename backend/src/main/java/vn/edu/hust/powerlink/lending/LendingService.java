package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Stream;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.exception.SuggestedAlternative;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.common.validation.StudentCodeValidator;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;

@Service
public class LendingService {

    private static final Duration HOLD_TTL = Duration.ofMinutes(5);
    private static final Duration LOAN_TTL = Duration.ofMinutes(120);
    private static final int MAX_EXTENSIONS = 2;
    private static final int FULL_CHARGE_PERCENT = 100;

    private static final String CODE_OUT_OF_STOCK = "OUT_OF_STOCK";
    private static final String CODE_ACTIVE_LIMIT_REACHED = "ACTIVE_LIMIT_REACHED";
    private static final String CODE_HOLD_EXPIRED = "HOLD_EXPIRED";
    private static final String CODE_INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_STUDENT_CODE_OR_QR = "studentCodeOrQr";
    private static final String FIELD_CONDITION_NOTE = "conditionNote";

    private static final String MSG_COUNTER_NOT_FOUND = "Counter not found: ";
    private static final String MSG_LOAN_NOT_FOUND = "Loan not found: ";

    private final LendingRepository lendingRepository;
    private final CounterService counterService;
    private final StudentIdentityResolver studentIdentityResolver;
    private final Clock clock;

    public LendingService(
            LendingRepository lendingRepository,
            CounterService counterService,
            StudentIdentityResolver studentIdentityResolver,
            Clock clock
    ) {
        this.lendingRepository = lendingRepository;
        this.counterService = counterService;
        this.studentIdentityResolver = studentIdentityResolver;
        this.clock = clock;
    }

    @Transactional
    public HoldResponse createHold(
            CreateHoldRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, requestBody.studentCode());
        String callerCode = studentIdentityResolver.assertStudentScope(
                request,
                authentication,
                requestBody.studentCode()
        );
        long counterId = requestBody.counterId();
        lendingRepository.findCounterById(counterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + counterId));

        // Serialize per-student hold/checkout transactions at top of lock DAG to avoid cross-table HELD+ACTIVE race.
        lendingRepository.acquireStudentLendingAdvisoryLock(callerCode);

        Instant heldAt = Instant.now(clock);
        Optional<LendingRepository.ExpiredHoldCandidate> staleHold =
                lendingRepository.expireStaleHoldForStudent(callerCode, heldAt);
        if (staleHold.isPresent()) {
            LendingRepository.ExpiredHoldCandidate expired = staleHold.get();
            lendingRepository.lockCountersByIdsOrdered(distinctSorted(expired.counterId(), counterId));
            lendingRepository.restoreCounterStock(expired.counterId(), 1, expired.needExtensionCord() ? 1 : 0);
            counterService.evictCountersAfterCommit();
        }

        if (lendingRepository.hasActiveHold(callerCode)
                || lendingRepository.hasActiveOrOverdueLoan(callerCode)) {
            throw new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
        }

        boolean needExtensionCord = Boolean.TRUE.equals(requestBody.needExtensionCord());
        String counterCode = lendingRepository.atomicClaimCounterForHold(counterId, needExtensionCord)
                .orElseThrow(() -> {
                    List<SuggestedAlternative> alternatives = counterService
                            .findSuggestedAlternatives(counterId, needExtensionCord);
                    return new ConflictException(CODE_OUT_OF_STOCK, null, alternatives);
                });

        long holdId = lendingRepository.nextHoldId();
        String pickupCode = String.format(Locale.ROOT, "PL-%04d", holdId);
        String qrPayload = "powerlink://hold/" + pickupCode + "/" + callerCode;
        Instant expiresAt = heldAt.plus(HOLD_TTL);

        try {
            lendingRepository.insertHold(
                    holdId,
                    counterId,
                    callerCode,
                    pickupCode,
                    qrPayload,
                    needExtensionCord,
                    requestBody.laptopBatteryPercent(),
                    heldAt,
                    expiresAt
            );
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }

        counterService.evictCountersAfterCommit();
        return new HoldResponse(
                holdId,
                pickupCode,
                qrPayload,
                counterCode,
                HoldStatus.HELD,
                needExtensionCord,
                heldAt,
                expiresAt
        );
    }

    @Transactional
    public HoldResponse cancelHold(
            long holdId,
            String studentCodeParam,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCodeParam);
        String callerCode = studentCodeParam != null
                ? studentIdentityResolver.assertStudentScope(request, authentication, studentCodeParam)
                : studentIdentityResolver.resolveCallerStudentCode(request, authentication);
        Instant now = Instant.now(clock);

        LendingRepository.HoldRow hold = lendingRepository.lockHoldByIdForUpdate(holdId)
                .orElseThrow(() -> new ResourceNotFoundException("Hold not found: " + holdId));

        if (!hold.studentCode().equals(callerCode)) {
            throw new ForbiddenScopeException(null);
        }
        if (hold.status() == HoldStatus.EXPIRED
                || (hold.status() == HoldStatus.HELD && !hold.expiresAt().isAfter(now))) {
            throw new ConflictException(CODE_HOLD_EXPIRED, null);
        }
        if (hold.status() != HoldStatus.HELD) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        int updated = lendingRepository.transitionHoldStatus(holdId, HoldStatus.HELD, HoldStatus.CANCELLED);
        if (updated != 1) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        lendingRepository.lockCounterForUpdate(hold.counterId());
        lendingRepository.restoreCounterStock(hold.counterId(), 1, hold.needExtensionCord() ? 1 : 0);
        counterService.evictCountersAfterCommit();

        return new HoldResponse(
                hold.id(),
                hold.pickupCode(),
                hold.qrPayload(),
                hold.counterCode(),
                HoldStatus.CANCELLED,
                hold.needExtensionCord(),
                hold.heldAt(),
                hold.expiresAt()
        );
    }

    @Transactional
    public LoanResponse extendLoan(
            long loanId,
            ExtendLoanRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, requestBody.studentCode());
        String callerCode = studentIdentityResolver.assertStudentScope(
                request,
                authentication,
                requestBody.studentCode()
        );
        Instant now = Instant.now(clock);

        LendingRepository.LoanLockRow loan = lendingRepository.lockLoanByIdForUpdate(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));

        if (!loan.studentCode().equals(callerCode)) {
            throw new ForbiddenScopeException(null);
        }
        if (loan.status() != LoanStatus.ACTIVE
                || loan.extensionCount() >= loan.maxExtensions()
                || !loan.dueAt().isAfter(now)) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        LendingRepository.CounterLockState counter = lendingRepository.lockCounterForUpdate(loan.counterId())
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + loan.counterId()));
        if (counter.availableBatteries() <= 0) {
            List<SuggestedAlternative> alternatives = counterService
                    .findSuggestedAlternatives(loan.counterId(), false);
            throw new ConflictException(CODE_OUT_OF_STOCK, null, alternatives);
        }

        Instant newDueAt = loan.dueAt().plus(Duration.ofMinutes(requestBody.extendMinutes()));
        lendingRepository.updateLoanExtended(loanId, newDueAt);

        return lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
    }

    @Transactional(readOnly = true)
    public LendingStatusResponse getStudentLendingStatus(
            String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        String callerCode = studentIdentityResolver.assertStudentScope(request, authentication, studentCode);
        HoldResponse activeHold = lendingRepository.findActiveHoldByStudent(callerCode).orElse(null);
        LoanResponse activeLoan = lendingRepository.findActiveLoanByStudent(callerCode).orElse(null);
        List<LoanResponse> history = lendingRepository.findReturnedLoansByStudent(callerCode);
        return new LendingStatusResponse(activeHold, activeLoan, history);
    }

    @Transactional(readOnly = true)
    public List<LoanResponse> listStaffLoans(Long counterId, List<LoanStatus> statuses, String studentCode) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        return lendingRepository.findStaffLoans(counterId, statuses, studentCode);
    }

    @Transactional
    public LoanResponse staffCheckout(StaffCheckoutRequest requestBody) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE_OR_QR, requestBody.studentCodeOrQr());
        Instant now = Instant.now(clock);
        long counterId = requestBody.counterId();
        String lookup = requestBody.studentCodeOrQr().trim();

        acquireAdvisoryLockForCheckout(requestBody.holdId(), lookup);
        CheckoutTarget target = resolveCheckoutTarget(requestBody, lookup, counterId, now);

        // Lock lending_counters after power_holds (global lock DAG: holds -> loans -> counters -> units).
        lendingRepository.lockCounterForUpdate(counterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + counterId));

        if (lendingRepository.hasActiveOrOverdueLoan(target.studentCode())) {
            throw new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
        }

        boolean hasExtensionCord = prepareCheckoutInventory(target, counterId, requestBody.needExtensionCord());

        LendingRepository.BatteryUnitRow unit = lendingRepository.lockFirstAvailableBatteryUnit(counterId)
                .orElseThrow(() -> new ConflictException(
                        CODE_OUT_OF_STOCK,
                        null,
                        counterService.findSuggestedAlternatives(counterId, hasExtensionCord)
                ));
        lendingRepository.updateBatteryUnitState(
                unit.id(),
                counterId,
                unit.chargePercent(),
                BatteryUnitStatus.LOANED
        );

        long loanId = insertLoanGuarded(
                counterId,
                unit.id(),
                target.hold() == null ? null : target.hold().id(),
                target.studentCode(),
                hasExtensionCord,
                now
        );

        counterService.evictCountersAfterCommit();
        return lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
    }

    @Transactional
    public LoanResponse staffReturn(long loanId, StaffReturnRequest requestBody) {
        InputGuards.rejectNullBytes(FIELD_CONDITION_NOTE, requestBody.conditionNote());
        Instant now = Instant.now(clock);
        long returnCounterId = requestBody.counterId();

        LendingRepository.LoanLockRow loan = lendingRepository.lockLoanByIdForUpdate(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        if (loan.status() == LoanStatus.RETURNED) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        lendingRepository.findCounterById(returnCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + returnCounterId));

        Long unitCounterId = lendingRepository.findBatteryUnitCounterId(loan.batteryUnitId())
                .orElse(loan.counterId());
        List<Long> orderedCounterIds = distinctSorted(loan.counterId(), returnCounterId, unitCounterId);
        lendingRepository.lockCountersByIdsOrdered(orderedCounterIds);

        List<LendingRepository.BatteryUnitRow> units =
                lendingRepository.lockBatteryUnitsOrdered(List.of(loan.batteryUnitId()));
        LendingRepository.BatteryUnitRow unit = units.stream()
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Battery unit not found: " + loan.batteryUnitId()));

        lendingRepository.updateBatteryUnitState(
                unit.id(),
                returnCounterId,
                FULL_CHARGE_PERCENT,
                BatteryUnitStatus.AVAILABLE
        );

        if (unit.counterId() == returnCounterId) {
            lendingRepository.restoreCounterStock(returnCounterId, 1, 0);
        } else {
            lendingRepository.transferBatteryAcrossCountersOnReturn(unit.counterId(), returnCounterId);
        }

        if (loan.hasExtensionCord()) {
            if (loan.counterId() == returnCounterId) {
                lendingRepository.restoreCounterStock(returnCounterId, 0, 1);
            } else {
                lendingRepository.transferCordAcrossCountersOnReturn(loan.counterId(), returnCounterId);
            }
        }

        lendingRepository.updateLoanReturned(loanId, now, InputGuards.trimToNull(requestBody.conditionNote()));
        counterService.evictCountersAfterCommit();

        return lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
    }

    @Transactional
    public LoanResponse staffSwap(long loanId, StaffSwapRequest requestBody) {
        long swapCounterId = requestBody.counterId();

        LendingRepository.LoanLockRow loan = lendingRepository.lockLoanByIdForUpdate(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        if (loan.status() != LoanStatus.ACTIVE) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        lendingRepository.findCounterById(swapCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + swapCounterId));

        Long unitCounterId = lendingRepository.findBatteryUnitCounterId(loan.batteryUnitId())
                .orElse(loan.counterId());
        List<Long> orderedCounterIds = distinctSorted(loan.counterId(), swapCounterId, unitCounterId);
        List<LendingRepository.CounterLockState> lockedCounters =
                lendingRepository.lockCountersByIdsOrdered(orderedCounterIds);
        LendingRepository.CounterLockState swapCounter = lockedCounters.stream()
                .filter(c -> c.id() == swapCounterId)
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + swapCounterId));

        if (swapCounter.availableBatteries() <= 0) {
            throw new ConflictException(
                    CODE_OUT_OF_STOCK,
                    null,
                    counterService.findSuggestedAlternatives(swapCounterId, false)
            );
        }

        LendingRepository.BatteryUnitRow replacement = lendingRepository
                .lockSwapReplacementBatteryUnit(swapCounterId, loan.batteryUnitId())
                .orElseThrow(() -> new ConflictException(
                        CODE_OUT_OF_STOCK,
                        null,
                        counterService.findSuggestedAlternatives(swapCounterId, false)
                ));

        List<LendingRepository.BatteryUnitRow> units = lendingRepository.lockBatteryUnitsOrdered(
                distinctSorted(loan.batteryUnitId(), replacement.id())
        );
        LendingRepository.BatteryUnitRow oldUnit = units.stream()
                .filter(u -> u.id() == loan.batteryUnitId())
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Battery unit not found: " + loan.batteryUnitId()));

        lendingRepository.updateBatteryUnitState(
                replacement.id(),
                swapCounterId,
                replacement.chargePercent(),
                BatteryUnitStatus.LOANED
        );
        lendingRepository.updateBatteryUnitState(
                oldUnit.id(),
                swapCounterId,
                FULL_CHARGE_PERCENT,
                BatteryUnitStatus.AVAILABLE
        );
        if (oldUnit.counterId() != swapCounterId) {
            lendingRepository.transferUnitAcrossCountersOnSwap(oldUnit.counterId(), swapCounterId);
        }

        lendingRepository.updateLoanSwappedBattery(loanId, replacement.id());
        counterService.evictCountersAfterCommit();

        return lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
    }

    @Transactional
    public CounterSummaryResponse staffRestock(long counterId, StaffRestockRequest requestBody) {
        int addedBatteries = requestBody.addedBatteries() == null ? 0 : requestBody.addedBatteries();
        int addedCords = requestBody.addedExtensionCords() == null ? 0 : requestBody.addedExtensionCords();

        LendingRepository.CounterLockState counter = lendingRepository.lockCounterForUpdate(counterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + counterId));

        lendingRepository.restockCounter(counterId, addedBatteries, addedCords);
        lendingRepository.insertRestockedBatteries(counterId, counter.code(), addedBatteries);
        counterService.evictCountersAfterCommit();

        return counterService.getCounterSummaryUncached(counterId);
    }

    private void acquireAdvisoryLockForCheckout(Long holdId, String lookup) {
        final String studentCode;
        if (holdId != null) {
            studentCode = lendingRepository.findStudentCodeByHoldId(holdId).orElse(null);
        } else if (StudentCodeValidator.isValidFormat(lookup)) {
            studentCode = lookup;
        } else {
            studentCode = lendingRepository.findStudentCodeByQrOrPickup(lookup).orElse(null);
        }
        if (studentCode != null) {
            lendingRepository.acquireStudentLendingAdvisoryLock(studentCode);
        }
    }

    private CheckoutTarget resolveCheckoutTarget(
            StaffCheckoutRequest requestBody,
            String lookup,
            long counterId,
            Instant now
    ) {
        if (requestBody.holdId() != null) {
            LendingRepository.HoldRow hold = lendingRepository.lockHoldByIdForUpdate(requestBody.holdId())
                    .orElseThrow(() -> new ResourceNotFoundException("Hold not found: " + requestBody.holdId()));
            validateHoldForCheckout(hold, counterId, lookup, now);
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        if (StudentCodeValidator.isValidFormat(lookup)) {
            // Walk-in checkout by studentCode auto-expires stale holds instead of blocking with 409 HOLD_EXPIRED.
            Optional<LendingRepository.ExpiredHoldCandidate> staleHold =
                    lendingRepository.expireStaleHoldForStudent(lookup, now);
            if (staleHold.isPresent()) {
                LendingRepository.ExpiredHoldCandidate expired = staleHold.get();
                lendingRepository.lockCountersByIdsOrdered(distinctSorted(expired.counterId(), counterId));
                lendingRepository.restoreCounterStock(expired.counterId(), 1, expired.needExtensionCord() ? 1 : 0);
                counterService.evictCountersAfterCommit();
            }
        }

        Optional<LendingRepository.HoldRow> activeHold =
                lendingRepository.lockActiveHoldByQrOrPickupOrStudent(lookup);
        if (activeHold.isPresent()) {
            LendingRepository.HoldRow hold = activeHold.get();
            if (hold.counterId() != counterId) {
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            if (!hold.expiresAt().isAfter(now)) {
                throw new ConflictException(CODE_HOLD_EXPIRED, null);
            }
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        Optional<LendingRepository.HoldRow> historicalHold =
                lendingRepository.lockLatestHoldByQrOrPickup(lookup);
        if (historicalHold.isPresent()) {
            LendingRepository.HoldRow hold = historicalHold.get();
            if (hold.status() == HoldStatus.EXPIRED || !hold.expiresAt().isAfter(now)) {
                throw new ConflictException(CODE_HOLD_EXPIRED, null);
            }
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }

        if (!StudentCodeValidator.isValidFormat(lookup)) {
            throw new BadRequestException(
                    "Invalid studentCodeOrQr.",
                    List.of(new FieldViolation("studentCodeOrQr", "must be valid student code or active hold QR"))
            );
        }
        return new CheckoutTarget(lookup, null);
    }

    private void validateHoldForCheckout(
            LendingRepository.HoldRow hold,
            long counterId,
            String lookup,
            Instant now
    ) {
        if (hold.counterId() != counterId) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }
        if (hold.status() == HoldStatus.EXPIRED
                || (hold.status() == HoldStatus.HELD && !hold.expiresAt().isAfter(now))) {
            throw new ConflictException(CODE_HOLD_EXPIRED, null);
        }
        if (hold.status() != HoldStatus.HELD) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }
        boolean matchesLookup = lookup.equals(hold.studentCode())
                || lookup.equals(hold.pickupCode())
                || lookup.equals(hold.qrPayload());
        if (!matchesLookup) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }
    }

    private boolean prepareCheckoutInventory(
            CheckoutTarget target,
            long counterId,
            Boolean requestedExtensionCord
    ) {
        if (target.hold() != null) {
            LendingRepository.HoldRow hold = target.hold();
            int updated = lendingRepository.transitionHoldStatus(hold.id(), HoldStatus.HELD, HoldStatus.CONVERTED);
            if (updated != 1) {
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            if (Boolean.TRUE.equals(requestedExtensionCord) && !hold.needExtensionCord()) {
                if (!lendingRepository.atomicClaimExtensionCord(counterId)) {
                    throw new ConflictException(
                            CODE_OUT_OF_STOCK,
                            null,
                            counterService.findSuggestedAlternatives(counterId, true)
                    );
                }
                return true;
            }
            return hold.needExtensionCord();
        }

        boolean needCord = Boolean.TRUE.equals(requestedExtensionCord);
        if (lendingRepository.atomicClaimCounterForHold(counterId, needCord).isEmpty()) {
            throw new ConflictException(
                    CODE_OUT_OF_STOCK,
                    null,
                    counterService.findSuggestedAlternatives(counterId, needCord)
            );
        }
        return needCord;
    }

    private long insertLoanGuarded(
            long counterId,
            long unitId,
            Long holdId,
            String studentCode,
            boolean hasExtensionCord,
            Instant now
    ) {
        Instant dueAt = now.plus(LOAN_TTL);
        try {
            return lendingRepository.insertLoan(
                    counterId,
                    unitId,
                    holdId,
                    studentCode,
                    hasExtensionCord,
                    now,
                    dueAt,
                    MAX_EXTENSIONS
            );
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }
    }

    private static List<Long> distinctSorted(Long... ids) {
        return Stream.of(ids)
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
    }

    private record CheckoutTarget(String studentCode, LendingRepository.HoldRow hold) {
    }
}
