package vn.edu.hust.powerlink.outlet;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkOutletProperties;
import vn.edu.hust.powerlink.config.TimeConfig;
import vn.edu.hust.powerlink.security.StudentIdentityResolver;
import vn.edu.hust.powerlink.topology.ShiftResolution;
import vn.edu.hust.powerlink.topology.ShiftService;
import vn.edu.hust.powerlink.vision.EffectiveDeskAvailabilityCalculator;
import vn.edu.hust.powerlink.vision.VisionRepository;

@Service
public class DeskLifecycleService {

    private static final String CODE_ACTIVE_LIMIT_REACHED = "ACTIVE_LIMIT_REACHED";
    private static final String CODE_NO_FREE_PORTS = "NO_FREE_PORTS";
    private static final String CODE_INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_SHIFT_CODE = "shiftCode";
    private static final String FIELD_NOTE = "note";
    private static final String MSG_DESK_NOT_FOUND = "Desk not found: ";
    private static final String ACTIVE_STUDENT_INDEX_NAME = "ux_desk_sessions_active_student";
    private static final String OPEN_REPORT_INDEX_NAME = "ux_desk_reports_open_desk_student";
    private static final long SECONDS_PER_MINUTE = 60L;

    private final DeskMutationRepository deskMutationRepository;
    private final ShiftService shiftService;
    private final StudentIdentityResolver studentIdentityResolver;
    private final CacheManager cacheManager;
    private final Clock clock;
    private final PowerlinkOutletProperties outletProperties;
    private final VisionRepository visionRepository;
    private final EffectiveDeskAvailabilityCalculator availabilityCalculator;

    public DeskLifecycleService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            StudentIdentityResolver studentIdentityResolver,
            CacheManager cacheManager,
            Clock clock
    ) {
        this(
                deskMutationRepository,
                shiftService,
                studentIdentityResolver,
                cacheManager,
                clock,
                new PowerlinkOutletProperties()
        );
    }

    public DeskLifecycleService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            StudentIdentityResolver studentIdentityResolver,
            CacheManager cacheManager,
            Clock clock,
            PowerlinkOutletProperties outletProperties
    ) {
        this(
                deskMutationRepository,
                shiftService,
                studentIdentityResolver,
                cacheManager,
                clock,
                outletProperties,
                null,
                new EffectiveDeskAvailabilityCalculator()
        );
    }

    @Autowired
    public DeskLifecycleService(
            DeskMutationRepository deskMutationRepository,
            ShiftService shiftService,
            StudentIdentityResolver studentIdentityResolver,
            CacheManager cacheManager,
            Clock clock,
            PowerlinkOutletProperties outletProperties,
            VisionRepository visionRepository,
            EffectiveDeskAvailabilityCalculator availabilityCalculator
    ) {
        this.deskMutationRepository = deskMutationRepository;
        this.shiftService = shiftService;
        this.studentIdentityResolver = studentIdentityResolver;
        this.cacheManager = cacheManager;
        this.clock = clock;
        this.outletProperties = outletProperties != null ? outletProperties : new PowerlinkOutletProperties();
        this.visionRepository = visionRepository;
        this.availabilityCalculator = availabilityCalculator != null
                ? availabilityCalculator
                : new EffectiveDeskAvailabilityCalculator();
    }

    @Transactional
    public DeskSessionResponse checkIn(
            long deskId,
            DeskCheckInRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, requestBody.studentCode());
        InputGuards.rejectNullBytes(FIELD_SHIFT_CODE, requestBody.shiftCode());
        String studentCode = studentIdentityResolver.assertStudentScope(
                request,
                authentication,
                requestBody.studentCode()
        );
        int portCount = requestBody.portCount() == null ? 1 : requestBody.portCount();
        ShiftResolution shiftResolution = shiftService.resolveCheckInShift(requestBody.shiftCode());
        Instant now = shiftResolution.nowIct().toInstant();
        Instant autoResetAt = computeAutoResetAt(shiftResolution.nowIct(), shiftResolution.windowEndTime());

        if (deskMutationRepository.hasActiveSession(studentCode)) {
            throw new ConflictException(
                    CODE_ACTIVE_LIMIT_REACHED,
                    "Student already holds an active desk session."
            );
        }

        assertNotBlockedByCameraOccupancy(deskId);

        DeskMutationRepository.DeskClaimResult claimedDesk = deskMutationRepository
                .atomicClaimPortsOnDesk(deskId, portCount, now)
                .orElseThrow(() -> resolveClaimFailure(deskId));

        List<Long> claimedPortIds = deskMutationRepository.claimAvailableOutletPorts(deskId, portCount);
        if (claimedPortIds.size() != portCount) {
            throw new ConflictException(
                    CODE_NO_FREE_PORTS,
                    "Selected desk does not have enough available outlet ports."
            );
        }

        long sessionId;
        try {
            sessionId = deskMutationRepository.insertActiveSession(
                    deskId,
                    studentCode,
                    shiftResolution.shiftEntity().getId(),
                    portCount,
                    now,
                    autoResetAt
            );
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolationForConstraint(ex, ACTIVE_STUDENT_INDEX_NAME)) {
                ConflictException conflict = new ConflictException(
                        CODE_ACTIVE_LIMIT_REACHED,
                        "Student already holds an active desk session."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        return new DeskSessionResponse(
                sessionId,
                claimedDesk.deskId(),
                claimedDesk.deskCode(),
                claimedDesk.roomCode(),
                DeskSessionStatus.ACTIVE,
                now,
                autoResetAt,
                null
        );
    }

    @Transactional
    public DeskSessionResponse leave(
            long deskId,
            DeskLeaveRequest requestBody,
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

        // Lock desks before desk_sessions and outlet_ports to maintain a strict single lock order.
        DeskMutationRepository.DeskLockState deskState = deskMutationRepository.lockDeskForUpdate(deskId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_DESK_NOT_FOUND + deskId));

        DeskMutationRepository.LockedSession session = resolveSessionForLeave(
                deskId,
                callerCode,
                requestBody.sessionId()
        );

        int updatedRows = deskMutationRepository.markSessionLeft(session.sessionId(), now);
        if (updatedRows != 1) {
            throw new ConflictException(
                    CODE_INVALID_STATE_TRANSITION,
                    "Desk session is no longer active."
            );
        }

        if (deskState.hasOutlet() && deskState.status() != DeskStatus.MAINTENANCE) {
            List<Long> releasedPortIds = deskMutationRepository.releaseInUseOutletPorts(
                    deskId,
                    session.portCount()
            );
            deskMutationRepository.restoreDeskPorts(deskId, releasedPortIds.size(), now);
        }

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        return new DeskSessionResponse(
                session.sessionId(),
                deskState.deskId(),
                deskState.deskCode(),
                deskState.roomCode(),
                DeskSessionStatus.LEFT,
                session.checkedInAt(),
                session.autoResetAt(),
                now
        );
    }

    @Transactional
    public DeskNodeDto report(
            long deskId,
            DeskReportRequest requestBody,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, requestBody.studentCode());
        InputGuards.rejectNullBytes(FIELD_NOTE, requestBody.note());
        String callerCode = studentIdentityResolver.assertStudentScope(
                request,
                authentication,
                requestBody.studentCode()
        );
        Instant now = Instant.now(clock);

        DeskMutationRepository.DeskLockState deskState = deskMutationRepository.lockDeskForUpdate(deskId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_DESK_NOT_FOUND + deskId));

        Optional<String> existingHolder = deskMutationRepository.findActiveHolderByDeskId(deskId);
        if (existingHolder.isPresent() && !existingHolder.get().equals(callerCode)) {
            // Prevent one student from forcibly auto-resetting another student's active session via report.
            throw new ConflictException(
                    CODE_INVALID_STATE_TRANSITION,
                    "Cannot alter desk status while another student holds an active session."
            );
        }

        long consensusWindowSeconds = outletProperties.consensusWindowMinutes() * SECONDS_PER_MINUTE;
        Instant cutoff = now.minusSeconds(consensusWindowSeconds);
        Instant expiresAt = now.plusSeconds(consensusWindowSeconds);
        int expiredMine = deskMutationRepository.expireStaleOpenReportsForDeskAndStudent(
                deskId,
                callerCode,
                now,
                cutoff
        );
        Optional<DeskMutationRepository.OpenReportRow> existingOpen =
                deskMutationRepository.findOpenReportByDeskAndStudent(deskId, callerCode);
        boolean superseded = false;
        if (existingOpen.isPresent()) {
            if (existingOpen.get().reportedStatus() == requestBody.reportedStatus()) {
                throw new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Student already has an open report on this desk."
                );
            }
            deskMutationRepository.supersedeOpenReport(existingOpen.get().id(), now);
            superseded = true;
        }

        String normalizedNote = InputGuards.trimToNull(requestBody.note());
        try {
            deskMutationRepository.insertDeskReport(
                    deskId,
                    callerCode,
                    requestBody.reportedStatus(),
                    normalizedNote,
                    now,
                    expiresAt
            );
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolationForConstraint(ex, OPEN_REPORT_INDEX_NAME)) {
                ConflictException conflict = new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Student already has an open report on this desk."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }

        boolean permanentMaintenance = deskState.status() == DeskStatus.MAINTENANCE
                && deskState.crowdOverrideStatus() == null;
        if (!deskState.hasOutlet() || existingHolder.isPresent() || permanentMaintenance) {
            // Never alter NO_OUTLET, permanent MAINTENANCE, or active desk_sessions from crowd reports.
            deskMutationRepository.touchDeskLastVerifiedAt(deskId, now);
        } else {
            DeskMutationRepository.DeskLockState effectiveState = deskState;
            if (effectiveState.crowdOverrideStatus() != null && (superseded || expiredMine > 0)) {
                ReportableDeskStatus overrideStatus =
                        ReportableDeskStatus.valueOf(effectiveState.crowdOverrideStatus());
                int remainingOverrideReporters = deskMutationRepository.countRecentDistinctOpenReporters(
                        deskId,
                        overrideStatus,
                        cutoff,
                        now
                );
                if (remainingOverrideReporters < outletProperties.reportConsensusThreshold()) {
                    deskMutationRepository.clearCrowdOverrideToAvailable(deskId, now);
                    effectiveState = new DeskMutationRepository.DeskLockState(
                            effectiveState.deskId(),
                            effectiveState.roomCode(),
                            effectiveState.deskCode(),
                            effectiveState.hasOutlet(),
                            DeskStatus.AVAILABLE,
                            effectiveState.totalPorts(),
                            effectiveState.totalPorts(),
                            null
                    );
                }
            }
            int distinctReporters = deskMutationRepository.countRecentDistinctOpenReporters(
                    deskId,
                    requestBody.reportedStatus(),
                    cutoff,
                    now
            );
            if (distinctReporters >= outletProperties.reportConsensusThreshold()) {
                applyConsensusTransition(deskId, effectiveState, requestBody.reportedStatus(), now);
            } else if (effectiveState.equals(deskState)) {
                deskMutationRepository.touchDeskLastVerifiedAt(deskId, now);
            }
        }

        DeskMutationRepository.DeskRow updatedDesk = deskMutationRepository.findDeskById(deskId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_DESK_NOT_FOUND + deskId));
        List<OutletPortDto> ports = deskMutationRepository.findPortsByDeskId(deskId);
        String activeHolder = deskMutationRepository.findActiveHolderByDeskId(deskId).orElse(null);

        EffectiveDeskAvailabilityCalculator.CameraRuntimeState cameraState = visionRepository == null
                ? null
                : visionRepository.findCameraByDeskId(deskId)
                        .map(cameraRow -> cameraRow.toRuntimeState())
                        .orElse(null);
        VisionRepository.VisionDeskRow visionRow = visionRepository == null || cameraState == null
                ? null
                : visionRepository.findDeskStateByDeskId(deskId).orElse(null);

        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        return RoomMapService.toDeskNode(
                updatedDesk,
                ports,
                activeHolder,
                null,
                cameraState,
                visionRow,
                availabilityCalculator
        );
    }

    private void applyConsensusTransition(
            long deskId,
            DeskMutationRepository.DeskLockState deskState,
            ReportableDeskStatus reportedStatus,
            Instant now
    ) {
        if (reportedStatus == ReportableDeskStatus.AVAILABLE) {
            if (deskState.crowdOverrideStatus() != null) {
                deskMutationRepository.clearCrowdOverrideToAvailable(deskId, now);
            } else {
                deskMutationRepository.touchDeskLastVerifiedAt(deskId, now);
            }
            return;
        }
        Instant defaultExpiry = now.plusSeconds(outletProperties.crowdOverrideTtlMinutes() * SECONDS_PER_MINUTE);
        Instant expiresAt = defaultExpiry;
        if (reportedStatus == ReportableDeskStatus.IN_USE) {
            Optional<LocalTime> shiftEnd = shiftService.findActiveShiftEnd(now);
            if (shiftEnd.isPresent()) {
                Instant shiftEndInstant = computeAutoResetAt(now.atZone(TimeConfig.HUST_ZONE), shiftEnd.get());
                if (shiftEndInstant.isBefore(defaultExpiry)) {
                    expiresAt = shiftEndInstant;
                }
            }
        }
        deskMutationRepository.applyCrowdOverrideState(deskId, reportedStatus, now, expiresAt);
    }

    @Transactional(readOnly = true)
    public Optional<DeskSessionResponse> getActiveDesk(
            String studentCode,
            HttpServletRequest request,
            Authentication authentication
    ) {
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, studentCode);
        String callerCode = studentIdentityResolver.assertStudentScope(request, authentication, studentCode);
        return deskMutationRepository.findActiveSessionByStudentCode(callerCode);
    }

    public static Instant computeAutoResetAt(ZonedDateTime nowIct, LocalTime targetWindowEnd) {
        LocalDate targetDate = nowIct.toLocalDate();
        if (!targetWindowEnd.isAfter(nowIct.toLocalTime())) {
            targetDate = targetDate.plusDays(1);
        }
        return ZonedDateTime.of(targetDate, targetWindowEnd, TimeConfig.HUST_ZONE).toInstant();
    }

    private void assertNotBlockedByCameraOccupancy(long deskId) {
        if (visionRepository == null) {
            return;
        }
        DeskMutationRepository.DeskLockState lockedDesk = deskMutationRepository.lockDeskForUpdate(deskId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_DESK_NOT_FOUND + deskId));
        Optional<VisionRepository.RoomCameraRow> cameraOpt = visionRepository.findCameraByDeskId(deskId);
        if (cameraOpt.isEmpty()) {
            return;
        }
        Optional<VisionRepository.VisionDeskRow> visionDeskOpt = visionRepository.findDeskStateByDeskId(deskId);
        if (visionDeskOpt.isEmpty()) {
            return;
        }
        boolean hasActiveCheckIn = deskMutationRepository.findActiveHolderByDeskId(deskId).isPresent();
        EffectiveDeskAvailabilityCalculator.EffectiveDeskState effective = availabilityCalculator.evaluate(
                lockedDesk.status(),
                lockedDesk.hasOutlet(),
                lockedDesk.freePorts(),
                hasActiveCheckIn,
                lockedDesk.crowdOverrideStatus(),
                cameraOpt.get().toRuntimeState(),
                visionDeskOpt.get().toSnapshot()
        );
        if (effective.cameraOccupiedBlockingCheckIn()) {
            throw new ConflictException(
                    CODE_NO_FREE_PORTS,
                    "Selected desk is currently occupied according to room vision sensor."
            );
        }
    }

    private RuntimeException resolveClaimFailure(long deskId) {
        Optional<DeskMutationRepository.DeskLockState> deskState = deskMutationRepository.lockDeskForUpdate(deskId);
        if (deskState.isEmpty()) {
            return new ResourceNotFoundException(MSG_DESK_NOT_FOUND + deskId);
        }
        return new ConflictException(
                CODE_NO_FREE_PORTS,
                "Selected desk does not have enough free outlet ports."
        );
    }

    private DeskMutationRepository.LockedSession resolveSessionForLeave(
            long deskId,
            String callerCode,
            Long requestedSessionId
    ) {
        if (requestedSessionId != null) {
            DeskMutationRepository.LockedSession session = deskMutationRepository
                    .findSessionForLeaveById(requestedSessionId, deskId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Desk session not found: " + requestedSessionId
                    ));
            if (!session.studentCode().equals(callerCode)) {
                throw new ForbiddenScopeException(
                        "Cannot leave a desk session owned by another student."
                );
            }
            if (session.status() != DeskSessionStatus.ACTIVE) {
                throw new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Desk session is not in ACTIVE status."
                );
            }
            return session;
        }
        return deskMutationRepository
                .findActiveSessionForLeave(deskId, callerCode)
                .orElseThrow(() -> new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "No active desk session found for student on desk " + deskId
                ));
    }
}
