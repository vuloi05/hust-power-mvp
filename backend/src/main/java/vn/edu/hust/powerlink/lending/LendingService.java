package vn.edu.hust.powerlink.lending;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenCounterScopeException;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.ForbiddenWalkInException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.exception.SuggestedAlternative;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.common.validation.StudentCodeValidator;
import vn.edu.hust.powerlink.config.PowerlinkLendingProperties;
import vn.edu.hust.powerlink.security.AdminPrincipal;
import vn.edu.hust.powerlink.security.StaffPrincipal;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;

@Service
public class LendingService {

    private static final Duration HOLD_TTL = Duration.ofMinutes(5);
    private static final int DEFAULT_LOAN_DURATION_MINUTES = 120;
    private static final int MIN_LOAN_DURATION_MINUTES = 30;
    private static final int LOAN_DURATION_STEP_MINUTES = 30;
    private static final List<Integer> DURATION_CANDIDATES =
            List.of(30, 60, 90, 120, 180, 240, 300, 360, 420, 480);
    private static final int MAX_EXTENSIONS = 2;
    private static final int FULL_CHARGE_PERCENT = 100;
    private static final int DEFAULT_CHARGING_RETURN_PERCENT = 20;

    private static final String CODE_OUT_OF_STOCK = "OUT_OF_STOCK";
    private static final String CODE_ACTIVE_LIMIT_REACHED = "ACTIVE_LIMIT_REACHED";
    private static final String CODE_HOLD_EXPIRED = "HOLD_EXPIRED";
    private static final String CODE_INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION";
    private static final String CODE_EXTENSION_WINDOW_NOT_OPEN = "EXTENSION_WINDOW_NOT_OPEN";
    private static final String CODE_CONFLICT_WRONG_COUNTER = "CONFLICT_WRONG_COUNTER";
    private static final String FIELD_REQUESTED_LOAN_MINUTES = "requestedLoanMinutes";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_LOAN_QR = "loanQr";
    private static final String FIELD_STUDENT_CODE_OR_QR = "studentCodeOrQr";
    private static final int MAX_LOAN_QR_LENGTH = 160;
    private static final String FIELD_CONDITION_NOTE = "conditionNote";
    private static final String FIELD_STATUS = "status";
    private static final String FIELD_CHARGE_PERCENT = "chargePercent";
    private static final String FIELD_RETURNED_UNIT_STATUS = "returnedUnitStatus";
    private static final String FIELD_RETURNED_CHARGE_PERCENT = "returnedChargePercent";
    private static final String FIELD_ADDED_BATTERIES = "addedBatteries";
    private static final String FIELD_ADDED_EXTENSION_CORDS = "addedExtensionCords";

    private static final String MSG_COUNTER_NOT_FOUND = "Counter not found: ";
    private static final String MSG_HOLD_NOT_FOUND = "Hold not found: ";
    private static final String MSG_LOAN_NOT_FOUND = "Loan not found: ";
    private static final String HOLD_QR_PREFIX = "powerlink://hold/";
    private static final Pattern HOLD_URI_PATTERN = Pattern.compile(
            "^powerlink://hold/([A-Za-z0-9_-]+)/([A-Za-z0-9_-]+)/?$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LEGACY_HOLD_URI_PATTERN = Pattern.compile(
            "^POWERLINK:HOLD:(\\d+):([A-Za-z0-9_-]+)$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PICKUP_CODE_PATTERN = Pattern.compile(
            "^PL-\\d+$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LOOKUP_HOLD_URI_PATTERN = Pattern.compile(
            "^powerlink://hold/(PL-\\d{3,})/([A-Za-z0-9_-]{4,32})/?$",
            Pattern.CASE_INSENSITIVE
    );

    private final LendingRepository lendingRepository;
    private final CounterService counterService;
    private final StudentIdentityResolver studentIdentityResolver;
    private final Clock clock;
    private final PowerlinkLendingProperties lendingProperties;
    private final ApplicationEventPublisher eventPublisher;

    public LendingService(
            LendingRepository lendingRepository,
            CounterService counterService,
            StudentIdentityResolver studentIdentityResolver,
            Clock clock
    ) {
        this(
                lendingRepository,
                counterService,
                studentIdentityResolver,
                clock,
                new PowerlinkLendingProperties(),
                _ -> {}
        );
    }

    public LendingService(
            LendingRepository lendingRepository,
            CounterService counterService,
            StudentIdentityResolver studentIdentityResolver,
            Clock clock,
            PowerlinkLendingProperties lendingProperties
    ) {
        this(
                lendingRepository,
                counterService,
                studentIdentityResolver,
                clock,
                lendingProperties,
                _ -> {}
        );
    }

    @Autowired
    public LendingService(
            LendingRepository lendingRepository,
            CounterService counterService,
            StudentIdentityResolver studentIdentityResolver,
            Clock clock,
            PowerlinkLendingProperties lendingProperties,
            ApplicationEventPublisher eventPublisher
    ) {
        this.lendingRepository = lendingRepository;
        this.counterService = counterService;
        this.studentIdentityResolver = studentIdentityResolver;
        this.clock = clock;
        this.lendingProperties = lendingProperties;
        this.eventPublisher = eventPublisher;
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
        LendingPolicyResponse policy = getLendingPolicy();
        int requestedLoanMinutes = resolveRequestedLoanMinutes(
                requestBody.requestedLoanMinutes(),
                policy.defaultDurationMinutes(),
                policy.maxLoanDurationMinutes()
        );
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
            publishLendingEvent(
                    expired.studentCode(),
                    LendingEventType.HOLD_EXPIRED,
                    expired.holdId(),
                    null,
                    expired.counterCode(),
                    null,
                    heldAt
            );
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
        String qrPayload = HOLD_QR_PREFIX + pickupCode + "/" + callerCode;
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
                    expiresAt,
                    requestedLoanMinutes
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
        publishLendingEvent(
                callerCode,
                LendingEventType.HOLD_CREATED,
                holdId,
                null,
                counterCode,
                null,
                heldAt
        );
        return new HoldResponse(
                holdId,
                pickupCode,
                qrPayload,
                counterCode,
                HoldStatus.HELD,
                needExtensionCord,
                heldAt,
                expiresAt,
                requestedLoanMinutes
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
                .orElseThrow(() -> new ResourceNotFoundException(MSG_HOLD_NOT_FOUND + holdId));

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
        publishLendingEvent(
                hold.studentCode(),
                LendingEventType.HOLD_CANCELLED,
                hold.id(),
                null,
                hold.counterCode(),
                null,
                now
        );

        return new HoldResponse(
                hold.id(),
                hold.pickupCode(),
                hold.qrPayload(),
                hold.counterCode(),
                HoldStatus.CANCELLED,
                hold.needExtensionCord(),
                hold.heldAt(),
                hold.expiresAt(),
                hold.requestedLoanMinutes()
        );
    }

    @Transactional
    public HoldResponse staffCancelHold(long holdId, Authentication authentication) {
        Instant now = Instant.now(clock);
        LendingRepository.HoldRow hold = lendingRepository.lockHoldByIdForUpdate(holdId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_HOLD_NOT_FOUND + holdId));
        resolveScopedCounterId(authentication, hold.counterId(), true);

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
        publishLendingEvent(
                hold.studentCode(),
                LendingEventType.HOLD_CANCELLED,
                hold.id(),
                null,
                hold.counterCode(),
                null,
                now
        );

        return new HoldResponse(
                hold.id(),
                hold.pickupCode(),
                hold.qrPayload(),
                hold.counterCode(),
                HoldStatus.CANCELLED,
                hold.needExtensionCord(),
                hold.heldAt(),
                hold.expiresAt(),
                hold.requestedLoanMinutes()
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

        int extensionWindowMinutes = resolvePolicySnapshot().extensionWindowMinutes();
        Duration remaining = Duration.between(now, loan.dueAt());
        if (remaining.compareTo(Duration.ofMinutes(extensionWindowMinutes)) > 0) {
            throw new ConflictException(CODE_EXTENSION_WINDOW_NOT_OPEN, null);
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

        LoanResponse updated = lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        publishLendingEvent(
                loan.studentCode(),
                LendingEventType.LOAN_EXTENDED,
                null,
                loan.id(),
                updated.counterCode(),
                updated.batterySerial(),
                now
        );
        return updated;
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
    public List<LoanResponse> listStaffLoans(
            Long counterId,
            List<LoanStatus> statuses,
            String studentCode,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        Long scopedCounterId = resolveScopedCounterId(authentication, counterId, false);
        return lendingRepository.findStaffLoans(scopedCounterId, statuses, studentCode);
    }

    @Transactional(readOnly = true)
    public List<StaffLoanLookupView> lookupCrossCounterLoans(
            String studentCode,
            String loanQr,
            Authentication authentication
    ) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException("Staff or admin authentication required.");
        }
        Object principal = authentication.getPrincipal();
        if (!(principal instanceof AdminPrincipal) && !(principal instanceof StaffPrincipal)) {
            throw new ForbiddenScopeException("Staff or admin privileges required.");
        }
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        InputGuards.rejectNullBytes(FIELD_LOAN_QR, loanQr);
        String normalizedStudent = InputGuards.trimToNull(studentCode);
        String normalizedQr = InputGuards.trimToNull(loanQr);
        if (normalizedStudent == null && normalizedQr == null) {
            throw new BadRequestException(
                    "Either studentCode or loanQr must be provided.",
                    List.of(new FieldViolation(FIELD_STUDENT_CODE, "must provide either studentCode or loanQr"))
            );
        }
        if (normalizedStudent != null && normalizedQr != null) {
            throw new BadRequestException(
                    "Provide only one of studentCode or loanQr.",
                    List.of(new FieldViolation(FIELD_LOAN_QR, "must not be combined with studentCode"))
            );
        }
        if (normalizedStudent != null) {
            if (!StudentCodeValidator.isValidFormat(normalizedStudent)) {
                throw new BadRequestException(
                        "Invalid studentCode.",
                        List.of(new FieldViolation(FIELD_STUDENT_CODE, "must match HUST student code format"))
                );
            }
            return lendingRepository.lookupCrossCounterActiveLoansByStudentCode(normalizedStudent);
        }
        if (normalizedQr == null || normalizedQr.length() > MAX_LOAN_QR_LENGTH) {
            throw invalidLoanQrException();
        }
        Matcher holdUriMatcher = LOOKUP_HOLD_URI_PATTERN.matcher(normalizedQr);
        if (holdUriMatcher.matches()) {
            String pickupCode = holdUriMatcher.group(1).toUpperCase(Locale.ROOT);
            String embeddedStudent = holdUriMatcher.group(2);
            if (!StudentCodeValidator.isValidFormat(embeddedStudent)) {
                throw invalidLoanQrException();
            }
            String canonicalQr = HOLD_QR_PREFIX + pickupCode + "/" + embeddedStudent;
            return lendingRepository.lookupCrossCounterActiveLoansByHoldQr(
                    canonicalQr, pickupCode, embeddedStudent
            );
        }
        throw invalidLoanQrException();
    }

    @Transactional(readOnly = true)
    public List<StaffHoldView> listStaffHolds(
            Long counterId,
            String studentCode,
            HoldStatus status,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        Long scopedCounterId = resolveScopedCounterId(authentication, counterId, false);
        return lendingRepository.findStaffHolds(scopedCounterId, studentCode, status, Instant.now(clock));
    }

    @Transactional(readOnly = true)
    public LendingPolicyResponse getLendingPolicy() {
        LendingRepository.LendingSettingsSnapshot snapshot = resolvePolicySnapshot();
        int effectiveMaxDuration = effectiveMaxLoanDurationMinutes(
                snapshot.maxLoanDurationMinutes(),
                lendingProperties.maxLoanDurationMinutes()
        );
        List<Integer> allowedDurations = DURATION_CANDIDATES.stream()
                .filter(minutes -> minutes <= effectiveMaxDuration)
                .toList();
        int defaultDuration = Math.min(DEFAULT_LOAN_DURATION_MINUTES, effectiveMaxDuration);
        return new LendingPolicyResponse(
                allowedDurations,
                defaultDuration,
                effectiveMaxDuration,
                snapshot.extensionWindowMinutes(),
                snapshot.loanReminderMinutes()
        );
    }

    @Transactional(readOnly = true)
    public StaffLendingSettingsResponse getStaffLendingSettings() {
        LendingRepository.LendingSettingsSnapshot snapshot = resolvePolicySnapshot();
        int effectiveMaxDuration = effectiveMaxLoanDurationMinutes(
                snapshot.maxLoanDurationMinutes(),
                lendingProperties.maxLoanDurationMinutes()
        );
        return new StaffLendingSettingsResponse(
                snapshot.allowWalkInUnregisteredCheckout(),
                lendingProperties.maxRestockDelta(),
                effectiveMaxDuration,
                snapshot.loanReminderMinutes(),
                snapshot.extensionWindowMinutes()
        );
    }

    @Transactional(readOnly = true)
    public StaffCheckoutPreviewResponse previewStaffCheckout(
            long counterId,
            String studentCodeOrQr,
            Long holdId,
            Boolean needExtensionCord,
            Integer requestedLoanMinutes,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE_OR_QR, studentCodeOrQr);
        long scopedCounterId = resolveScopedCounterId(authentication, counterId, true);
        LendingPolicyResponse policy = getLendingPolicy();
        if (requestedLoanMinutes != null) {
            resolveRequestedLoanMinutes(
                    requestedLoanMinutes,
                    policy.defaultDurationMinutes(),
                    policy.maxLoanDurationMinutes()
            );
        }

        Instant now = Instant.now(clock);
        NormalizedCheckoutLookup lookup = normalizeCheckoutLookup(studentCodeOrQr);
        if (lookup.kind() == LookupKind.INVALID) {
            throw invalidCheckoutLookupException();
        }

        Long effectiveHoldId = holdId;
        if (effectiveHoldId == null && lookup.kind() == LookupKind.LEGACY_HOLD_URI) {
            effectiveHoldId = lookup.holdId();
        }

        CheckoutTarget target = resolveCheckoutPreviewTarget(effectiveHoldId, lookup, scopedCounterId, now);
        String targetStudentCode = target.studentCode();
        Optional<String> studentDisplayName = lendingRepository.findStudentDisplayName(targetStudentCode);
        boolean registeredStudent = studentDisplayName.isPresent()
                || lendingRepository.isRegisteredActiveStudent(targetStudentCode);

        if (target.hold() == null
                && !lendingRepository.isWalkInUnregisteredCheckoutAllowed()
                && !registeredStudent) {
            throw new ForbiddenWalkInException(
                    "Walk-in checkout for unregistered students is disabled."
            );
        }

        LendingRepository.CounterRow counter = lendingRepository.findCounterById(scopedCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + scopedCounterId));

        if (lendingRepository.hasActiveOrOverdueLoan(targetStudentCode)) {
            throw new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
        }

        boolean effectiveNeedCord = target.hold() != null
                ? target.hold().needExtensionCord() || Boolean.TRUE.equals(needExtensionCord)
                : Boolean.TRUE.equals(needExtensionCord);

        if (target.hold() == null) {
            if (counter.availableBatteries() <= 0
                    || (effectiveNeedCord && counter.availableExtensionCords() <= 0)) {
                throw new ConflictException(
                        CODE_OUT_OF_STOCK,
                        null,
                        counterService.findSuggestedAlternatives(scopedCounterId, effectiveNeedCord)
                );
            }
        } else if (Boolean.TRUE.equals(needExtensionCord)
                && !target.hold().needExtensionCord()
                && counter.availableExtensionCords() <= 0) {
            throw new ConflictException(
                    CODE_OUT_OF_STOCK,
                    null,
                    counterService.findSuggestedAlternatives(scopedCounterId, true)
            );
        }

        LendingRepository.BatteryUnitRow suggestedUnit = lendingRepository
                .findFirstAvailableBatteryUnit(scopedCounterId)
                .orElseThrow(() -> new ConflictException(
                        CODE_OUT_OF_STOCK,
                        null,
                        counterService.findSuggestedAlternatives(scopedCounterId, effectiveNeedCord)
                ));

        int fallbackDuration = target.hold() != null
                ? clampHoldDuration(target.hold().requestedLoanMinutes(), policy.maxLoanDurationMinutes())
                : policy.defaultDurationMinutes();
        int effectiveLoanMinutes = requestedLoanMinutes != null ? requestedLoanMinutes : fallbackDuration;
        Instant expectedDueAt = now.plus(Duration.ofMinutes(effectiveLoanMinutes));

        String resolvedName = target.hold() != null && target.hold().studentName() != null
                ? target.hold().studentName()
                : studentDisplayName.orElse(null);

        return new StaffCheckoutPreviewResponse(
                targetStudentCode,
                resolvedName,
                registeredStudent,
                scopedCounterId,
                counter.code(),
                target.hold() == null ? null : target.hold().id(),
                target.hold() == null ? null : target.hold().pickupCode(),
                suggestedUnit.id(),
                suggestedUnit.serialCode(),
                suggestedUnit.chargePercent(),
                counter.availableBatteries(),
                counter.totalBatteries(),
                effectiveNeedCord,
                effectiveLoanMinutes,
                expectedDueAt
        );
    }

    @Transactional
    public LoanResponse staffCheckout(StaffCheckoutRequest requestBody, Authentication authentication) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE_OR_QR, requestBody.studentCodeOrQr());
        long counterId = resolveScopedCounterId(authentication, requestBody.counterId(), true);
        LendingPolicyResponse policy = getLendingPolicy();
        Integer explicitDuration = requestBody.requestedLoanMinutes();
        if (explicitDuration != null) {
            resolveRequestedLoanMinutes(
                    explicitDuration,
                    policy.defaultDurationMinutes(),
                    policy.maxLoanDurationMinutes()
            );
        }
        Instant now = Instant.now(clock);
        NormalizedCheckoutLookup lookup = normalizeCheckoutLookup(requestBody.studentCodeOrQr());
        if (lookup.kind() == LookupKind.INVALID) {
            throw invalidCheckoutLookupException();
        }

        Long effectiveHoldId = requestBody.holdId();
        if (effectiveHoldId == null && lookup.kind() == LookupKind.LEGACY_HOLD_URI) {
            effectiveHoldId = lookup.holdId();
        }

        acquireAdvisoryLockForCheckout(effectiveHoldId, lookup);
        CheckoutTarget target = resolveCheckoutTarget(effectiveHoldId, lookup, counterId, now);

        if (target.hold() == null
                && !lendingRepository.isWalkInUnregisteredCheckoutAllowed()
                && !lendingRepository.isRegisteredActiveStudent(target.studentCode())) {
            throw new ForbiddenWalkInException(
                    "Walk-in checkout for unregistered students is disabled."
            );
        }

        // Lock lending_counters after power_holds (global lock DAG: holds -> loans -> counters -> units).
        lendingRepository.lockCounterForUpdate(counterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + counterId));

        if (lendingRepository.hasActiveOrOverdueLoan(target.studentCode())) {
            throw new ConflictException(CODE_ACTIVE_LIMIT_REACHED, null);
        }

        boolean hasExtensionCord = prepareCheckoutInventory(target, counterId, requestBody.needExtensionCord());

        LendingRepository.BatteryUnitRow unit = resolveBatteryUnitForCheckout(
                counterId,
                requestBody.expectedBatteryUnitId(),
                hasExtensionCord
        );
        lendingRepository.updateBatteryUnitState(
                unit.id(),
                counterId,
                unit.chargePercent(),
                BatteryUnitStatus.LOANED
        );

        int fallbackDuration = target.hold() != null
                ? clampHoldDuration(target.hold().requestedLoanMinutes(), policy.maxLoanDurationMinutes())
                : policy.defaultDurationMinutes();
        int effectiveLoanMinutes = explicitDuration != null ? explicitDuration : fallbackDuration;

        long loanId = insertLoanGuarded(
                counterId,
                unit.id(),
                target.hold() == null ? null : target.hold().id(),
                target.studentCode(),
                hasExtensionCord,
                now,
                effectiveLoanMinutes
        );

        counterService.evictCountersAfterCommit();
        LoanResponse loan = lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        publishLendingEvent(
                loan.studentCode(),
                LendingEventType.LOAN_CHECKED_OUT,
                target.hold() == null ? null : target.hold().id(),
                loan.loanId(),
                loan.counterCode(),
                loan.batterySerial(),
                now
        );
        return loan;
    }

    @Transactional
    public LoanResponse staffReturn(long loanId, StaffReturnRequest requestBody, Authentication authentication) {
        InputGuards.rejectNullBytes(FIELD_CONDITION_NOTE, requestBody.conditionNote());
        long returnCounterId = resolveScopedCounterId(authentication, requestBody.counterId(), true);
        ResolvedReturnedUnit returnedUnit = resolveReturnedUnitState(
                requestBody.returnedUnitStatus(),
                requestBody.returnedChargePercent(),
                FIELD_RETURNED_UNIT_STATUS,
                FIELD_RETURNED_CHARGE_PERCENT
        );
        Instant now = Instant.now(clock);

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
                returnedUnit.chargePercent(),
                returnedUnit.status()
        );

        boolean becomesAvailable = returnedUnit.status() == BatteryUnitStatus.AVAILABLE;
        if (unit.counterId() == returnCounterId) {
            if (becomesAvailable) {
                lendingRepository.restoreCounterStock(returnCounterId, 1, 0);
            }
        } else {
            lendingRepository.transferBatteryAcrossCountersOnReturn(
                    unit.counterId(),
                    returnCounterId,
                    becomesAvailable
            );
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

        LoanResponse updated = lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        publishLendingEvent(
                loan.studentCode(),
                LendingEventType.LOAN_RETURNED,
                null,
                loan.id(),
                updated.counterCode(),
                updated.batterySerial(),
                now
        );
        return updated;
    }

    @Transactional
    public LoanResponse staffSwap(long loanId, StaffSwapRequest requestBody, Authentication authentication) {
        long swapCounterId = resolveScopedCounterId(authentication, requestBody.counterId(), true);
        ResolvedReturnedUnit returnedUnit = resolveReturnedUnitState(
                requestBody.returnedUnitStatus(),
                requestBody.returnedChargePercent(),
                FIELD_RETURNED_UNIT_STATUS,
                FIELD_RETURNED_CHARGE_PERCENT
        );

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
                returnedUnit.chargePercent(),
                returnedUnit.status()
        );
        if (oldUnit.counterId() != swapCounterId) {
            lendingRepository.transferUnitAcrossCountersOnSwap(oldUnit.counterId(), swapCounterId);
        }
        if (returnedUnit.status() != BatteryUnitStatus.AVAILABLE) {
            lendingRepository.adjustAvailableBatteries(swapCounterId, -1);
        }

        lendingRepository.updateLoanSwappedBattery(loanId, replacement.id());
        counterService.evictCountersAfterCommit();

        LoanResponse updated = lendingRepository.findLoanResponseById(loanId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_LOAN_NOT_FOUND + loanId));
        publishLendingEvent(
                loan.studentCode(),
                LendingEventType.LOAN_SWAPPED,
                null,
                loan.id(),
                updated.counterCode(),
                updated.batterySerial(),
                Instant.now(clock)
        );
        return updated;
    }

    @Transactional
    public CounterSummaryResponse staffRestock(
            long counterId,
            StaffRestockRequest requestBody,
            Authentication authentication
    ) {
        long scopedCounterId = resolveScopedCounterId(authentication, counterId, true);
        int addedBatteries = requestBody.addedBatteries() == null ? 0 : requestBody.addedBatteries();
        int addedCords = requestBody.addedExtensionCords() == null ? 0 : requestBody.addedExtensionCords();
        int maxDelta = lendingProperties.maxRestockDelta();
        if (addedBatteries > maxDelta) {
            throw new BadRequestException(
                    "addedBatteries exceeds maximum allowed restock delta (" + maxDelta + ").",
                    List.of(new FieldViolation(FIELD_ADDED_BATTERIES, "must be <= " + maxDelta))
            );
        }
        if (addedCords > maxDelta) {
            throw new BadRequestException(
                    "addedExtensionCords exceeds maximum allowed restock delta (" + maxDelta + ").",
                    List.of(new FieldViolation(FIELD_ADDED_EXTENSION_CORDS, "must be <= " + maxDelta))
            );
        }

        LendingRepository.CounterLockState counter = lendingRepository.lockCounterForUpdate(scopedCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + scopedCounterId));

        lendingRepository.restockCounter(scopedCounterId, addedBatteries, addedCords);
        lendingRepository.insertRestockedBatteries(scopedCounterId, counter.code(), addedBatteries);
        counterService.evictCountersAfterCommit();

        return counterService.getCounterSummaryUncached(scopedCounterId);
    }

    @Transactional(readOnly = true)
    public List<BatteryUnitView> listCounterBatteryUnits(long counterId, Authentication authentication) {
        long scopedCounterId = resolveScopedCounterId(authentication, counterId, true);
        lendingRepository.findCounterById(scopedCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + scopedCounterId));
        return lendingRepository.findBatteryUnitsByCounter(scopedCounterId);
    }

    @Transactional
    public BatteryUnitView updateCounterBatteryUnit(
            long counterId,
            long unitId,
            StaffBatteryUnitPatchRequest requestBody,
            Authentication authentication
    ) {
        long scopedCounterId = resolveScopedCounterId(authentication, counterId, true);
        BatteryUnitStatus targetStatus = requestBody.status();
        if (targetStatus == BatteryUnitStatus.LOANED) {
            throw new BadRequestException(
                    "Cannot manually transition a battery unit to LOANED.",
                    List.of(new FieldViolation(FIELD_STATUS, "must be AVAILABLE, CHARGING, DAMAGED, or MAINTENANCE"))
            );
        }

        // Strict lock DAG: lock lending_counters BEFORE battery_units.
        lendingRepository.lockCounterForUpdate(scopedCounterId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_COUNTER_NOT_FOUND + scopedCounterId));
        LendingRepository.BatteryUnitRow unit = lendingRepository
                .lockBatteryUnitByIdAndCounterForUpdate(unitId, scopedCounterId)
                .orElseThrow(() -> new ResourceNotFoundException("Battery unit not found: " + unitId));
        if (unit.status() == BatteryUnitStatus.LOANED) {
            throw new ConflictException(
                    CODE_INVALID_STATE_TRANSITION,
                    "Cannot manually update a currently loaned battery unit."
            );
        }

        int nextCharge = resolvePatchedChargePercent(targetStatus, requestBody.chargePercent(), unit);
        lendingRepository.updateBatteryUnitState(unit.id(), scopedCounterId, nextCharge, targetStatus);
        if (unit.status() != BatteryUnitStatus.AVAILABLE && targetStatus == BatteryUnitStatus.AVAILABLE) {
            lendingRepository.adjustAvailableBatteries(scopedCounterId, 1);
        } else if (unit.status() == BatteryUnitStatus.AVAILABLE && targetStatus != BatteryUnitStatus.AVAILABLE) {
            lendingRepository.adjustAvailableBatteries(scopedCounterId, -1);
        }
        counterService.evictCountersAfterCommit();
        return new BatteryUnitView(unit.id(), scopedCounterId, unit.serialCode(), nextCharge, targetStatus);
    }

    private Long resolveScopedCounterId(
            Authentication authentication,
            Long requestedCounterId,
            boolean requireCounterId
    ) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException("Staff or admin authentication required.");
        }
        Object principal = authentication.getPrincipal();
        if (principal instanceof AdminPrincipal) {
            if (requireCounterId && requestedCounterId == null) {
                throw new BadRequestException(
                        "counterId is required.",
                        List.of(new FieldViolation("counterId", "must not be null"))
                );
            }
            return requestedCounterId;
        }
        if (principal instanceof StaffPrincipal staff) {
            if (staff.counterCode() == null || staff.counterCode().isBlank()) {
                throw new ForbiddenCounterScopeException("Staff account is not assigned to a lending counter.");
            }
            long assignedCounterId = lendingRepository.findCounterIdByCode(staff.counterCode())
                    .orElseThrow(() -> new ForbiddenCounterScopeException(
                            "Assigned lending counter not found for staff account."
                    ));
            if (requestedCounterId != null && !Objects.equals(requestedCounterId, assignedCounterId)) {
                throw new ForbiddenCounterScopeException(
                        "Staff account is restricted to its assigned lending counter."
                );
            }
            return assignedCounterId;
        }
        throw new ForbiddenScopeException("Staff or admin privileges required.");
    }

    private static ResolvedReturnedUnit resolveReturnedUnitState(
            BatteryUnitStatus requestedStatus,
            Integer requestedChargePercent,
            String statusField,
            String chargeField
    ) {
        BatteryUnitStatus effectiveStatus = requestedStatus == null
                ? BatteryUnitStatus.CHARGING
                : requestedStatus;
        if (effectiveStatus == BatteryUnitStatus.LOANED || effectiveStatus == BatteryUnitStatus.MAINTENANCE) {
            throw new BadRequestException(
                    "Invalid returnedUnitStatus.",
                    List.of(new FieldViolation(statusField, "must be CHARGING, AVAILABLE, or DAMAGED"))
            );
        }
        int effectiveCharge;
        if (requestedChargePercent == null) {
            effectiveCharge = switch (effectiveStatus) {
                case CHARGING -> DEFAULT_CHARGING_RETURN_PERCENT;
                case DAMAGED -> 0;
                case AVAILABLE -> FULL_CHARGE_PERCENT;
                default -> 0;
            };
        } else {
            if (requestedChargePercent < 0 || requestedChargePercent > FULL_CHARGE_PERCENT) {
                throw new BadRequestException(
                        "Invalid returnedChargePercent.",
                        List.of(new FieldViolation(chargeField, "must be between 0 and 100"))
                );
            }
            if (effectiveStatus == BatteryUnitStatus.AVAILABLE && requestedChargePercent != FULL_CHARGE_PERCENT) {
                throw new BadRequestException(
                        "AVAILABLE returned unit must have 100% charge.",
                        List.of(new FieldViolation(chargeField, "must be 100 when status is AVAILABLE"))
                );
            }
            effectiveCharge = requestedChargePercent;
        }
        return new ResolvedReturnedUnit(effectiveStatus, effectiveCharge);
    }

    private static int resolvePatchedChargePercent(
            BatteryUnitStatus targetStatus,
            Integer requestedChargePercent,
            LendingRepository.BatteryUnitRow currentUnit
    ) {
        if (requestedChargePercent == null) {
            return targetStatus == BatteryUnitStatus.AVAILABLE
                    ? FULL_CHARGE_PERCENT
                    : currentUnit.chargePercent();
        }
        if (requestedChargePercent < 0 || requestedChargePercent > FULL_CHARGE_PERCENT) {
            throw new BadRequestException(
                    "Invalid chargePercent.",
                    List.of(new FieldViolation(FIELD_CHARGE_PERCENT, "must be between 0 and 100"))
            );
        }
        if (targetStatus == BatteryUnitStatus.AVAILABLE && requestedChargePercent != FULL_CHARGE_PERCENT) {
            throw new BadRequestException(
                    "AVAILABLE battery unit must have 100% charge.",
                    List.of(new FieldViolation(FIELD_CHARGE_PERCENT, "must be 100 when status is AVAILABLE"))
            );
        }
        return requestedChargePercent;
    }

    private record ResolvedReturnedUnit(BatteryUnitStatus status, int chargePercent) {
    }

    static NormalizedCheckoutLookup normalizeCheckoutLookup(String rawLookup) {
        if (rawLookup == null) {
            return new NormalizedCheckoutLookup(LookupKind.INVALID, "", null, null, null, null);
        }
        String trimmed = rawLookup.trim();
        if (trimmed.isEmpty()) {
            return new NormalizedCheckoutLookup(LookupKind.INVALID, "", null, null, null, null);
        }

        Matcher holdUriMatcher = HOLD_URI_PATTERN.matcher(trimmed);
        if (holdUriMatcher.matches()) {
            String pickupCode = holdUriMatcher.group(1).toUpperCase(Locale.ROOT);
            String studentCode = holdUriMatcher.group(2);
            if (!StudentCodeValidator.isValidFormat(studentCode)) {
                return new NormalizedCheckoutLookup(LookupKind.INVALID, trimmed, null, null, null, null);
            }
            return new NormalizedCheckoutLookup(
                    LookupKind.HOLD_URI,
                    trimmed,
                    null,
                    pickupCode,
                    studentCode,
                    HOLD_QR_PREFIX + pickupCode + "/" + studentCode
            );
        }

        Matcher legacyMatcher = LEGACY_HOLD_URI_PATTERN.matcher(trimmed);
        if (legacyMatcher.matches()) {
            long parsedHoldId;
            try {
                parsedHoldId = Long.parseLong(legacyMatcher.group(1));
            } catch (NumberFormatException ex) {
                return new NormalizedCheckoutLookup(LookupKind.INVALID, trimmed, null, null, null, null);
            }
            if (parsedHoldId <= 0L) {
                return new NormalizedCheckoutLookup(LookupKind.INVALID, trimmed, null, null, null, null);
            }
            String pickupCode = legacyMatcher.group(2).toUpperCase(Locale.ROOT);
            return new NormalizedCheckoutLookup(
                    LookupKind.LEGACY_HOLD_URI,
                    trimmed,
                    parsedHoldId,
                    pickupCode,
                    null,
                    null
            );
        }

        if (PICKUP_CODE_PATTERN.matcher(trimmed).matches()) {
            String pickupCode = trimmed.toUpperCase(Locale.ROOT);
            return new NormalizedCheckoutLookup(
                    LookupKind.PICKUP_CODE,
                    trimmed,
                    null,
                    pickupCode,
                    null,
                    null
            );
        }

        if (StudentCodeValidator.isValidFormat(trimmed)) {
            return new NormalizedCheckoutLookup(
                    LookupKind.STUDENT_CODE,
                    trimmed,
                    null,
                    null,
                    trimmed,
                    null
            );
        }

        return new NormalizedCheckoutLookup(LookupKind.INVALID, trimmed, null, null, null, null);
    }

    private void acquireAdvisoryLockForCheckout(Long effectiveHoldId, NormalizedCheckoutLookup lookup) {
        final String studentCode;
        if (effectiveHoldId != null) {
            studentCode = lendingRepository.findStudentCodeByHoldId(effectiveHoldId).orElse(null);
        } else if (lookup.kind() == LookupKind.STUDENT_CODE) {
            studentCode = lookup.studentCode();
        } else if (lookup.kind() == LookupKind.HOLD_URI) {
            studentCode = lendingRepository.findStudentCodeByQrOrPickup(lookup.canonicalQrPayload())
                    .or(() -> lendingRepository.findStudentCodeByQrOrPickup(lookup.pickupCode()))
                    .orElse(lookup.studentCode());
        } else {
            studentCode = lendingRepository.findStudentCodeByQrOrPickup(lookup.pickupCode()).orElse(null);
        }
        if (studentCode != null) {
            lendingRepository.acquireStudentLendingAdvisoryLock(studentCode);
        }
    }

    private CheckoutTarget resolveCheckoutTarget(
            Long effectiveHoldId,
            NormalizedCheckoutLookup lookup,
            long counterId,
            Instant now
    ) {
        if (effectiveHoldId != null) {
            LendingRepository.HoldRow hold = lendingRepository.lockHoldByIdForUpdate(effectiveHoldId)
                    .orElseThrow(() -> new ResourceNotFoundException(MSG_HOLD_NOT_FOUND + effectiveHoldId));
            validateHoldForCheckout(hold, counterId, lookup, now);
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        if (lookup.kind() == LookupKind.STUDENT_CODE) {
            // Walk-in checkout by studentCode auto-expires stale holds instead of blocking with 409 HOLD_EXPIRED.
            Optional<LendingRepository.ExpiredHoldCandidate> staleHold =
                    lendingRepository.expireStaleHoldForStudent(lookup.studentCode(), now);
            if (staleHold.isPresent()) {
                LendingRepository.ExpiredHoldCandidate expired = staleHold.get();
                lendingRepository.lockCountersByIdsOrdered(distinctSorted(expired.counterId(), counterId));
                lendingRepository.restoreCounterStock(expired.counterId(), 1, expired.needExtensionCord() ? 1 : 0);
                counterService.evictCountersAfterCommit();
                publishLendingEvent(
                        expired.studentCode(),
                        LendingEventType.HOLD_EXPIRED,
                        expired.holdId(),
                        null,
                        expired.counterCode(),
                        null,
                        now
                );
            }
        }

        Optional<LendingRepository.HoldRow> activeHold = findActiveHoldForLookup(lookup);
        if (activeHold.isPresent()) {
            LendingRepository.HoldRow hold = activeHold.get();
            if (lookup.kind() == LookupKind.HOLD_URI && !lookup.studentCode().equals(hold.studentCode())) {
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            if (hold.counterId() != counterId) {
                throw new ConflictException(CODE_CONFLICT_WRONG_COUNTER, "Hold belongs to another counter.");
            }
            if (!hold.expiresAt().isAfter(now)) {
                throw new ConflictException(CODE_HOLD_EXPIRED, null);
            }
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        if (lookup.kind() != LookupKind.STUDENT_CODE) {
            Optional<LendingRepository.HoldRow> historicalHold = findLatestHoldForLookup(lookup);
            if (historicalHold.isPresent()) {
                LendingRepository.HoldRow hold = historicalHold.get();
                if (lookup.kind() == LookupKind.HOLD_URI && !lookup.studentCode().equals(hold.studentCode())) {
                    throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
                }
                if (hold.status() == HoldStatus.EXPIRED || !hold.expiresAt().isAfter(now)) {
                    throw new ConflictException(CODE_HOLD_EXPIRED, null);
                }
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            throw invalidCheckoutLookupException();
        }

        return new CheckoutTarget(lookup.studentCode(), null);
    }

    private Optional<LendingRepository.HoldRow> findActiveHoldForLookup(NormalizedCheckoutLookup lookup) {
        if (lookup.kind() == LookupKind.HOLD_URI) {
            return lendingRepository.lockActiveHoldByQrOrPickupOrStudent(lookup.canonicalQrPayload())
                    .or(() -> lendingRepository.lockActiveHoldByQrOrPickupOrStudent(lookup.pickupCode()));
        }
        return lendingRepository.lockActiveHoldByQrOrPickupOrStudent(lookup.dbLookupKey());
    }

    private Optional<LendingRepository.HoldRow> findLatestHoldForLookup(NormalizedCheckoutLookup lookup) {
        if (lookup.kind() == LookupKind.HOLD_URI) {
            return lendingRepository.lockLatestHoldByQrOrPickup(lookup.canonicalQrPayload())
                    .or(() -> lendingRepository.lockLatestHoldByQrOrPickup(lookup.pickupCode()));
        }
        return lendingRepository.lockLatestHoldByQrOrPickup(lookup.dbLookupKey());
    }

    private CheckoutTarget resolveCheckoutPreviewTarget(
            Long effectiveHoldId,
            NormalizedCheckoutLookup lookup,
            long counterId,
            Instant now
    ) {
        if (effectiveHoldId != null) {
            LendingRepository.HoldRow hold = lendingRepository.findHoldById(effectiveHoldId)
                    .orElseThrow(() -> new ResourceNotFoundException(MSG_HOLD_NOT_FOUND + effectiveHoldId));
            validateHoldForCheckout(hold, counterId, lookup, now);
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        Optional<LendingRepository.HoldRow> activeHold = findActiveHoldForLookupReadOnly(lookup);
        if (activeHold.isPresent()) {
            LendingRepository.HoldRow hold = activeHold.get();
            if (lookup.kind() == LookupKind.STUDENT_CODE && !hold.expiresAt().isAfter(now)) {
                return new CheckoutTarget(lookup.studentCode(), null);
            }
            if (lookup.kind() == LookupKind.HOLD_URI && !lookup.studentCode().equals(hold.studentCode())) {
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            if (hold.counterId() != counterId) {
                throw new ConflictException(CODE_CONFLICT_WRONG_COUNTER, "Hold belongs to another counter.");
            }
            if (!hold.expiresAt().isAfter(now)) {
                throw new ConflictException(CODE_HOLD_EXPIRED, null);
            }
            return new CheckoutTarget(hold.studentCode(), hold);
        }

        if (lookup.kind() != LookupKind.STUDENT_CODE) {
            Optional<LendingRepository.HoldRow> historicalHold = findLatestHoldForLookupReadOnly(lookup);
            if (historicalHold.isPresent()) {
                LendingRepository.HoldRow hold = historicalHold.get();
                if (lookup.kind() == LookupKind.HOLD_URI && !lookup.studentCode().equals(hold.studentCode())) {
                    throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
                }
                if (hold.status() == HoldStatus.EXPIRED || !hold.expiresAt().isAfter(now)) {
                    throw new ConflictException(CODE_HOLD_EXPIRED, null);
                }
                throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
            }
            throw invalidCheckoutLookupException();
        }

        return new CheckoutTarget(lookup.studentCode(), null);
    }

    private Optional<LendingRepository.HoldRow> findActiveHoldForLookupReadOnly(NormalizedCheckoutLookup lookup) {
        if (lookup.kind() == LookupKind.HOLD_URI) {
            return lendingRepository.findActiveHoldByQrOrPickupOrStudent(lookup.canonicalQrPayload())
                    .or(() -> lendingRepository.findActiveHoldByQrOrPickupOrStudent(lookup.pickupCode()));
        }
        return lendingRepository.findActiveHoldByQrOrPickupOrStudent(lookup.dbLookupKey());
    }

    private Optional<LendingRepository.HoldRow> findLatestHoldForLookupReadOnly(NormalizedCheckoutLookup lookup) {
        if (lookup.kind() == LookupKind.HOLD_URI) {
            return lendingRepository.findLatestHoldByQrOrPickup(lookup.canonicalQrPayload())
                    .or(() -> lendingRepository.findLatestHoldByQrOrPickup(lookup.pickupCode()));
        }
        return lendingRepository.findLatestHoldByQrOrPickup(lookup.dbLookupKey());
    }

    private LendingRepository.BatteryUnitRow resolveBatteryUnitForCheckout(
            long counterId,
            Long expectedBatteryUnitId,
            boolean hasExtensionCord
    ) {
        if (expectedBatteryUnitId != null) {
            Optional<LendingRepository.BatteryUnitRow> pinned = lendingRepository
                    .lockBatteryUnitByIdAndCounterForUpdate(expectedBatteryUnitId, counterId)
                    .filter(u -> u.status() == BatteryUnitStatus.AVAILABLE);
            if (pinned.isPresent()) {
                return pinned.get();
            }
        }
        return lendingRepository.lockFirstAvailableBatteryUnit(counterId)
                .orElseThrow(() -> new ConflictException(
                        CODE_OUT_OF_STOCK,
                        null,
                        counterService.findSuggestedAlternatives(counterId, hasExtensionCord)
                ));
    }

    private void publishLendingEvent(
            String studentCode,
            LendingEventType eventType,
            Long holdId,
            Long loanId,
            String counterCode,
            String batterySerial,
            Instant occurredAt
    ) {
        if (studentCode == null || studentCode.isBlank()) {
            return;
        }
        eventPublisher.publishEvent(new LendingStateChangedEvent(
                studentCode,
                eventType,
                holdId,
                loanId,
                counterCode,
                batterySerial,
                occurredAt
        ));
    }

    private void validateHoldForCheckout(
            LendingRepository.HoldRow hold,
            long counterId,
            NormalizedCheckoutLookup lookup,
            Instant now
    ) {
        if (hold.counterId() != counterId) {
            throw new ConflictException(CODE_CONFLICT_WRONG_COUNTER, "Hold belongs to another counter.");
        }
        if (hold.status() == HoldStatus.EXPIRED
                || (hold.status() == HoldStatus.HELD && !hold.expiresAt().isAfter(now))) {
            throw new ConflictException(CODE_HOLD_EXPIRED, null);
        }
        if (hold.status() != HoldStatus.HELD) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }
        boolean matchesLookup = switch (lookup.kind()) {
            case HOLD_URI -> lookup.studentCode().equals(hold.studentCode())
                    && (lookup.pickupCode().equalsIgnoreCase(hold.pickupCode())
                            || lookup.canonicalQrPayload().equalsIgnoreCase(hold.qrPayload()));
            case LEGACY_HOLD_URI -> Objects.equals(lookup.holdId(), hold.id())
                    && lookup.pickupCode().equalsIgnoreCase(hold.pickupCode());
            case PICKUP_CODE -> lookup.pickupCode().equalsIgnoreCase(hold.pickupCode());
            case STUDENT_CODE -> lookup.studentCode().equals(hold.studentCode());
            case INVALID -> false;
        };
        if (!matchesLookup) {
            throw new ConflictException(CODE_INVALID_STATE_TRANSITION, null);
        }
    }

    private static BadRequestException invalidCheckoutLookupException() {
        return new BadRequestException(
                "Invalid studentCodeOrQr.",
                List.of(new FieldViolation(
                        FIELD_STUDENT_CODE_OR_QR,
                        "must be valid student code or active hold QR"
                ))
        );
    }

    private static BadRequestException invalidLoanQrException() {
        return new BadRequestException(
                "Invalid loanQr: provide exact studentCode or full student-bound hold QR payload.",
                List.of(new FieldViolation(
                        FIELD_LOAN_QR,
                        "must be a valid student-bound hold QR (powerlink://hold/PL-xxxx/studentCode)"
                ))
        );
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
            Instant now,
            int requestedLoanMinutes
    ) {
        Instant dueAt = now.plus(Duration.ofMinutes(requestedLoanMinutes));
        try {
            if (requestedLoanMinutes == DEFAULT_LOAN_DURATION_MINUTES) {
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
            }
            return lendingRepository.insertLoan(
                    counterId,
                    unitId,
                    holdId,
                    studentCode,
                    hasExtensionCord,
                    now,
                    dueAt,
                    MAX_EXTENSIONS,
                    requestedLoanMinutes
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

    private LendingRepository.LendingSettingsSnapshot resolvePolicySnapshot() {
        LendingRepository.LendingSettingsSnapshot snapshot = lendingRepository.findLendingPolicySettings();
        if (snapshot != null) {
            return snapshot;
        }
        return new LendingRepository.LendingSettingsSnapshot(
                lendingRepository.isWalkInUnregisteredCheckoutAllowed(),
                lendingProperties.maxLoanDurationMinutes(),
                lendingProperties.loanReminderMinutes(),
                lendingProperties.extensionWindowMinutes()
        );
    }

    private static int resolveRequestedLoanMinutes(
            Integer requestedLoanMinutes,
            int defaultDurationMinutes,
            int maxDurationMinutes
    ) {
        if (requestedLoanMinutes == null) {
            return defaultDurationMinutes;
        }
        if (requestedLoanMinutes < MIN_LOAN_DURATION_MINUTES
                || requestedLoanMinutes > maxDurationMinutes
                || requestedLoanMinutes % LOAN_DURATION_STEP_MINUTES != 0) {
            throw new BadRequestException(
                    "Invalid requestedLoanMinutes.",
                    List.of(new FieldViolation(
                            FIELD_REQUESTED_LOAN_MINUTES,
                            "must be a multiple of 30 between 30 and " + maxDurationMinutes
                    ))
            );
        }
        return requestedLoanMinutes;
    }

    static int effectiveMaxLoanDurationMinutes(int dbMaxDuration, int propertyMaxDuration) {
        return PowerlinkLendingProperties.snapLoanDurationMinutes(Math.min(dbMaxDuration, propertyMaxDuration));
    }

    static int clampHoldDuration(int holdRequestedMinutes, int maxDurationMinutes) {
        int safeMax = PowerlinkLendingProperties.snapLoanDurationMinutes(maxDurationMinutes);
        int candidate = holdRequestedMinutes >= MIN_LOAN_DURATION_MINUTES
                ? PowerlinkLendingProperties.snapLoanDurationMinutes(holdRequestedMinutes)
                : DEFAULT_LOAN_DURATION_MINUTES;
        return Math.min(candidate, safeMax);
    }

    private static List<Long> distinctSorted(Long... ids) {
        return Stream.of(ids)
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
    }

    enum LookupKind {
        HOLD_URI,
        LEGACY_HOLD_URI,
        PICKUP_CODE,
        STUDENT_CODE,
        INVALID
    }

    record NormalizedCheckoutLookup(
            LookupKind kind,
            String raw,
            Long holdId,
            String pickupCode,
            String studentCode,
            String canonicalQrPayload
    ) {
        String dbLookupKey() {
            return switch (kind) {
                case HOLD_URI -> canonicalQrPayload;
                case LEGACY_HOLD_URI, PICKUP_CODE -> pickupCode;
                case STUDENT_CODE -> studentCode;
                case INVALID -> raw;
            };
        }
    }

    private record CheckoutTarget(String studentCode, LendingRepository.HoldRow hold) {
    }
}
