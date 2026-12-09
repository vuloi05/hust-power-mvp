package vn.edu.hust.powerlink.admin;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ResourceNotFoundException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;
import vn.edu.hust.powerlink.common.util.PgErrorUtils;
import vn.edu.hust.powerlink.common.util.PostCommitCacheEvictor;
import vn.edu.hust.powerlink.common.util.RoomCodeNormalizer;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.CacheNames;
import vn.edu.hust.powerlink.config.PowerlinkLendingProperties;
import vn.edu.hust.powerlink.config.PowerlinkOutletProperties;
import vn.edu.hust.powerlink.lending.CounterService;
import vn.edu.hust.powerlink.lending.CounterSummaryResponse;
import vn.edu.hust.powerlink.outlet.DeskMutationRepository;
import vn.edu.hust.powerlink.outlet.DeskStatus;
import vn.edu.hust.powerlink.outlet.ReportTriageStatus;
import vn.edu.hust.powerlink.outlet.ReportableDeskStatus;
import vn.edu.hust.powerlink.security.AppUserEntity;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.security.UserRefreshTokenRepository;
import vn.edu.hust.powerlink.topology.ShiftService;

@Service
public class AdminService {

    private static final Logger log = LoggerFactory.getLogger(AdminService.class);
    private static final Pattern USERNAME_PATTERN = Pattern.compile("^[a-zA-Z0-9_.-]{3,64}$");
    private static final int MIN_DISPLAY_NAME_LENGTH = 2;
    private static final int MAX_DISPLAY_NAME_LENGTH = 120;
    private static final String CODE_DUPLICATE_USER = "DUPLICATE_USER";
    private static final String CODE_INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION";
    private static final String FIELD_ROLE = "role";
    private static final String FIELD_STUDENT_CODE = "studentCode";
    private static final String FIELD_COUNTER_ID = "counterId";
    private static final String FIELD_COUNTER_CODE = "counterCode";
    private static final String FIELD_DISPLAY_NAME = "displayName";
    private static final String FIELD_PASSWORD = "password";
    private static final String FIELD_USERNAME = "username";
    private static final String FIELD_BUILDING_CODE = "buildingCode";
    private static final String FIELD_RESOLUTION_NOTE = "resolutionNote";
    private static final String MSG_USER_NOT_FOUND = "User not found: ";
    private static final String MSG_REPORT_NOT_FOUND = "Desk report not found: ";
    private static final String MSG_MUST_NOT_BE_BLANK = "must not be blank";
    private static final String SIBLING_TRIAGE_CLOSE_NOTE = "Closed alongside admin desk triage";
    private static final long SECONDS_PER_MINUTE = 60L;

    private final AdminRepository adminRepository;
    private final AppUserRepository appUserRepository;
    private final DeskMutationRepository deskMutationRepository;
    private final CounterService counterService;
    private final ShiftService shiftService;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokenService;
    private final UserRefreshTokenRepository refreshTokenRepository;
    private final CacheManager cacheManager;
    private final Clock clock;
    private final PowerlinkLendingProperties lendingProperties;
    private final PowerlinkOutletProperties outletProperties;

    public AdminService(
            AdminRepository adminRepository,
            AppUserRepository appUserRepository,
            DeskMutationRepository deskMutationRepository,
            CounterService counterService,
            ShiftService shiftService,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            UserRefreshTokenRepository refreshTokenRepository,
            CacheManager cacheManager,
            Clock clock
    ) {
        this(
                adminRepository,
                appUserRepository,
                deskMutationRepository,
                counterService,
                shiftService,
                passwordEncoder,
                tokenService,
                refreshTokenRepository,
                cacheManager,
                clock,
                new PowerlinkLendingProperties(),
                new PowerlinkOutletProperties()
        );
    }

    public AdminService(
            AdminRepository adminRepository,
            AppUserRepository appUserRepository,
            DeskMutationRepository deskMutationRepository,
            CounterService counterService,
            ShiftService shiftService,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            UserRefreshTokenRepository refreshTokenRepository,
            CacheManager cacheManager,
            Clock clock,
            PowerlinkLendingProperties lendingProperties
    ) {
        this(
                adminRepository,
                appUserRepository,
                deskMutationRepository,
                counterService,
                shiftService,
                passwordEncoder,
                tokenService,
                refreshTokenRepository,
                cacheManager,
                clock,
                lendingProperties,
                new PowerlinkOutletProperties()
        );
    }

    @Autowired
    public AdminService(
            AdminRepository adminRepository,
            AppUserRepository appUserRepository,
            DeskMutationRepository deskMutationRepository,
            CounterService counterService,
            ShiftService shiftService,
            PasswordEncoder passwordEncoder,
            TokenService tokenService,
            UserRefreshTokenRepository refreshTokenRepository,
            CacheManager cacheManager,
            Clock clock,
            PowerlinkLendingProperties lendingProperties,
            PowerlinkOutletProperties outletProperties
    ) {
        this.adminRepository = adminRepository;
        this.appUserRepository = appUserRepository;
        this.deskMutationRepository = deskMutationRepository;
        this.counterService = counterService;
        this.shiftService = shiftService;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
        this.refreshTokenRepository = refreshTokenRepository;
        this.cacheManager = cacheManager;
        this.clock = clock;
        this.lendingProperties = lendingProperties;
        this.outletProperties = outletProperties;
    }

    @Transactional(readOnly = true)
    public AdminOverviewResponse getOverview() {
        AdminRepository.OverviewMetrics metrics = adminRepository.findOverviewMetrics();
        String currentShiftCode = shiftService.getCurrentShifts().currentShift().code();
        List<CounterSummaryResponse> counters = counterService.getCountersUncached();
        return new AdminOverviewResponse(
                metrics.totalBuildings(),
                metrics.enabledBuildings(),
                currentShiftCode,
                metrics.totalDesks(),
                metrics.desksWithOutlets(),
                metrics.totalOutletPorts(),
                metrics.freeOutletPorts(),
                metrics.maintenanceDesksCount(),
                metrics.activeDeskSessions(),
                metrics.activeHolds(),
                metrics.activeLoans(),
                metrics.overdueLoans(),
                metrics.openReportsCount(),
                metrics.totalBatteries(),
                metrics.availableBatteries(),
                metrics.totalExtensionCords(),
                metrics.availableExtensionCords(),
                counters
        );
    }

    @Transactional(readOnly = true)
    public AdminBuildingsResponse getBuildings() {
        return new AdminBuildingsResponse(adminRepository.findBuildings());
    }

    @Transactional
    public AdminBuildingView patchBuilding(
            String buildingCode,
            AdminBuildingPatchRequest request,
            String adminUsername
    ) {
        String actor = requireAdminActor(adminUsername);
        InputGuards.rejectNullBytes(FIELD_BUILDING_CODE, buildingCode);
        validateBuildingPatchRequest(request);
        String normalizedCode = RoomCodeNormalizer.normalizeBuildingCode(buildingCode);
        if (normalizedCode.isEmpty()) {
            throw new BadRequestException(
                    "Building code is required.",
                    List.of(new FieldViolation(FIELD_BUILDING_CODE, MSG_MUST_NOT_BE_BLANK))
            );
        }

        int updated = adminRepository.updateBuilding(normalizedCode, request);
        if (updated != 1) {
            throw new ResourceNotFoundException("Building not found: " + normalizedCode);
        }
        PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        AdminBuildingView updatedView = adminRepository.findBuildingByCode(normalizedCode)
                .orElseThrow(() -> new ResourceNotFoundException("Building not found: " + normalizedCode));
        log.info("AUDIT admin={} action=PATCH_BUILDING target={} powerLinkEnabled={}",
                actor, normalizedCode, updatedView.powerLinkEnabled());
        return updatedView;
    }

    @Transactional(readOnly = true)
    public AdminUsersResponse getUsers() {
        return new AdminUsersResponse(adminRepository.findAllUsers());
    }

    @Transactional
    public AdminUserView createUser(AdminUserCreateRequest request, String adminUsername) {
        String actor = requireAdminActor(adminUsername);
        InputGuards.rejectNullBytes(FIELD_USERNAME, request.username());
        InputGuards.rejectNullBytes(FIELD_PASSWORD, request.password());
        InputGuards.rejectOversizedPasswordBytes(FIELD_PASSWORD, request.password());
        InputGuards.rejectNullBytes(FIELD_ROLE, request.role());
        InputGuards.rejectNullBytes(FIELD_DISPLAY_NAME, request.displayName());
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, request.studentCode());
        InputGuards.rejectNullBytes(FIELD_COUNTER_CODE, request.counterCode());

        String normalizedUsername = request.username().trim();
        if (!USERNAME_PATTERN.matcher(normalizedUsername).matches()) {
            throw new BadRequestException(
                    "Invalid username format.",
                    List.of(new FieldViolation(
                            FIELD_USERNAME,
                            "must be 3-64 alphanumeric, underscore, dot, or hyphen chars"
                    ))
            );
        }

        String normalizedDisplayName = normalizeAndValidateDisplayName(request.displayName());
        String dbRole = normalizeRole(request.role());
        String normalizedStudentCode = InputGuards.trimToNull(request.studentCode());
        Long resolvedCounterId = resolveCounterId(request.counterId(), request.counterCode());
        validateRoleFieldConsistency(dbRole, normalizedStudentCode, resolvedCounterId);

        Instant now = Instant.now(clock);
        boolean enabled = request.enabled() == null || request.enabled();
        AppUserEntity entity = new AppUserEntity(
                normalizedUsername,
                passwordEncoder.encode(request.password()),
                dbRole,
                normalizedDisplayName,
                normalizedStudentCode,
                resolvedCounterId,
                enabled,
                now,
                now
        );
        entity.setEmailVerified(true);
        entity.setEmailVerifiedAt(now);

        AppUserEntity saved;
        try {
            saved = appUserRepository.saveAndFlush(entity);
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(
                        CODE_DUPLICATE_USER,
                        "Username or student code already exists."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }
        AdminUserView createdView = adminRepository.findUserViewById(saved.getId())
                .orElseThrow(() -> new ResourceNotFoundException(MSG_USER_NOT_FOUND + saved.getId()));
        log.info("AUDIT admin={} action=CREATE_USER targetId={} targetUsername={} role={} enabled={}",
                actor, createdView.id(), createdView.username(), createdView.role(), createdView.enabled());
        return createdView;
    }

    @Transactional
    public AdminUserView patchUser(long id, AdminUserPatchRequest request, String currentAdminUsername) {
        String actor = requireAdminActor(currentAdminUsername);
        if (request.password() == null
                && request.role() == null
                && request.displayName() == null
                && request.studentCode() == null
                && request.counterId() == null
                && request.counterCode() == null
                && request.enabled() == null) {
            throw new BadRequestException(
                    "At least one user field must be provided.",
                    List.of(new FieldViolation("request", "must provide at least one field to update"))
            );
        }

        InputGuards.rejectNullBytes(FIELD_PASSWORD, request.password());
        InputGuards.rejectOversizedPasswordBytes(FIELD_PASSWORD, request.password());
        InputGuards.rejectNullBytes(FIELD_ROLE, request.role());
        InputGuards.rejectNullBytes(FIELD_DISPLAY_NAME, request.displayName());
        InputGuards.rejectNullBytes(FIELD_STUDENT_CODE, request.studentCode());
        InputGuards.rejectNullBytes(FIELD_COUNTER_CODE, request.counterCode());

        // Lock target user and all active admins in ascending ID order before reading to prevent lost updates.
        List<AdminRepository.LockedUserRoleRow> lockedRows = adminRepository.lockTargetAndActiveAdminsForUpdate(id);
        AppUserEntity existing = appUserRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_USER_NOT_FOUND + id));

        String targetRole = request.role() != null ? normalizeRole(request.role()) : existing.getRole();
        boolean targetEnabled = request.enabled() != null ? request.enabled() : existing.isEnabled();

        if (existing.getUsername().equals(actor)) {
            if (!targetEnabled) {
                throw new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Admin cannot disable their own account."
                );
            }
            if (!TokenService.ROLE_ADMIN.equals(targetRole)) {
                throw new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Admin cannot demote their own account."
                );
            }
        }

        if (TokenService.ROLE_ADMIN.equals(existing.getRole())
                && existing.isEnabled()
                && (!targetEnabled || !TokenService.ROLE_ADMIN.equals(targetRole))) {
            long activeAdminCount = lockedRows.stream()
                    .filter(row -> TokenService.ROLE_ADMIN.equals(row.role()) && row.enabled())
                    .count();
            if (activeAdminCount <= 1L) {
                throw new ConflictException(
                        CODE_INVALID_STATE_TRANSITION,
                        "Cannot disable or demote the last active admin account."
                );
            }
        }

        String targetStudentCode = resolveTargetStudentCode(existing, targetRole, request.studentCode());
        Long targetCounterId = resolveTargetCounterId(existing, targetRole, request.counterId(), request.counterCode());
        validateRoleFieldConsistency(targetRole, targetStudentCode, targetCounterId);

        String previousRole = existing.getRole();
        boolean previousEnabled = existing.isEnabled();
        Long previousCounterId = existing.getAssignedCounterId();
        boolean passwordChanged = false;

        if (request.password() != null) {
            if (request.password().isBlank()) {
                throw new BadRequestException(
                        "Password must not be blank.",
                        List.of(new FieldViolation(FIELD_PASSWORD, MSG_MUST_NOT_BE_BLANK))
                );
            }
            existing.setPasswordHash(passwordEncoder.encode(request.password()));
            passwordChanged = true;
        }
        if (request.displayName() != null) {
            existing.setDisplayName(normalizeAndValidateDisplayName(request.displayName()));
        }

        boolean securityChanged = passwordChanged
                || (previousEnabled && !targetEnabled)
                || !Objects.equals(previousRole, targetRole)
                || !Objects.equals(previousCounterId, targetCounterId);

        Instant now = Instant.now(clock);
        existing.setRole(targetRole);
        existing.setStudentCode(targetStudentCode);
        existing.setAssignedCounterId(targetCounterId);
        existing.setEnabled(targetEnabled);
        if (request.enabled() != null) {
            existing.setBootstrapDisabled(false);
        }
        if (passwordChanged) {
            existing.setMustSetPassword(false);
        }
        if (securityChanged) {
            existing.setTokenVersion(existing.getTokenVersion() + 1L);
        }
        existing.setUpdatedAt(now);

        try {
            appUserRepository.saveAndFlush(existing);
        } catch (DataIntegrityViolationException ex) {
            if (PgErrorUtils.isUniqueViolation(ex)) {
                ConflictException conflict = new ConflictException(
                        CODE_DUPLICATE_USER,
                        "Username or student code already exists."
                );
                conflict.initCause(ex);
                throw conflict;
            }
            throw ex;
        }
        if (securityChanged) {
            refreshTokenRepository.revokeAllActiveByUserId(existing.getId(), now);
            String targetUsername = existing.getUsername();
            PostCommitCacheEvictor.runAfterCommit(() -> tokenService.revokeAllForUser(targetUsername));
        }
        AdminUserView updatedView = adminRepository.findUserViewById(id)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_USER_NOT_FOUND + id));
        log.info("AUDIT admin={} action=PATCH_USER targetId={} targetUsername={} role={} enabled={} securityChanged={}",
                actor, updatedView.id(), updatedView.username(), updatedView.role(),
                updatedView.enabled(), securityChanged);
        return updatedView;
    }

    @Transactional(readOnly = true)
    public AdminReportsResponse getReports(ReportTriageStatus statusFilter) {
        return new AdminReportsResponse(adminRepository.findReports(statusFilter));
    }

    @Transactional
    public AdminReportView triageReport(long reportId, AdminReportPatchRequest request, String adminUsername) {
        String actor = requireAdminActor(adminUsername);
        InputGuards.rejectNullBytes(FIELD_RESOLUTION_NOTE, request.resolutionNote());
        if (request.status() == ReportTriageStatus.OPEN) {
            throw new BadRequestException(
                    "Target triage status must be RESOLVED or DISMISSED.",
                    List.of(new FieldViolation("status", "must be RESOLVED or DISMISSED"))
            );
        }

        long deskId = adminRepository.findReportTargetDeskId(reportId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_REPORT_NOT_FOUND + reportId));

        // Maintain strict global lock order: desks -> desk_sessions -> outlet_ports -> desk_reports.
        DeskMutationRepository.DeskLockState deskState = deskMutationRepository.lockDeskForUpdate(deskId)
                .orElseThrow(() -> new ResourceNotFoundException("Desk not found: " + deskId));
        AdminRepository.LockedReportRow lockedReport = adminRepository.lockReportForUpdate(reportId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_REPORT_NOT_FOUND + reportId));

        if (lockedReport.status() != ReportTriageStatus.OPEN) {
            throw new ConflictException(
                    CODE_INVALID_STATE_TRANSITION,
                    "Desk report has already been triaged."
            );
        }

        Instant now = Instant.now(clock);
        DeskStatusAction action = request.deskStatusAction() == null
                ? DeskStatusAction.KEEP
                : request.deskStatusAction();

        String note = InputGuards.trimToNull(request.resolutionNote());
        adminRepository.updateReportTriage(reportId, request.status(), now, actor, note);

        boolean deskMutated = applyDeskStatusAction(deskId, deskState, request.status(), action, now);

        if (deskMutated) {
            boolean closeMaintenanceSiblings =
                    request.status() == ReportTriageStatus.RESOLVED
                            && (lockedReport.reportedStatus() == ReportableDeskStatus.MAINTENANCE
                                    || action == DeskStatusAction.SET_MAINTENANCE);
            adminRepository.dismissSiblingOpenReports(
                    deskId,
                    reportId,
                    now,
                    actor,
                    SIBLING_TRIAGE_CLOSE_NOTE,
                    closeMaintenanceSiblings
            );
            PostCommitCacheEvictor.evictAfterCommit(cacheManager, CacheNames.BUILDINGS, CacheNames.ROOMS);
        }
        AdminReportView view = adminRepository.findReportViewById(reportId)
                .orElseThrow(() -> new ResourceNotFoundException(MSG_REPORT_NOT_FOUND + reportId));
        log.info("AUDIT admin={} action=TRIAGE_REPORT reportId={} deskId={} status={} deskAction={}",
                actor, reportId, deskId, request.status(), action);
        return view;
    }

    private boolean applyDeskStatusAction(
            long deskId,
            DeskMutationRepository.DeskLockState deskState,
            ReportTriageStatus triageStatus,
            DeskStatusAction action,
            Instant now
    ) {
        if (action == DeskStatusAction.KEEP) {
            if (deskState.crowdOverrideStatus() != null) {
                if (triageStatus == ReportTriageStatus.DISMISSED) {
                    return reevaluateCrowdOverride(deskId, deskState, now);
                }
                ensureCrowdOverrideExpiry(deskId, now);
            }
            return false;
        }
        if (action == DeskStatusAction.SET_AVAILABLE) {
            if (deskState.hasOutlet()) {
                deskMutationRepository.applyReportState(deskId, ReportableDeskStatus.AVAILABLE, now);
            } else {
                // Preserve chk_desks_outlet_ports invariant (has_outlet=FALSE => free_ports=0, NO_OUTLET).
                adminRepository.updateNoOutletDeskStatus(deskId, DeskStatus.NO_OUTLET, now);
            }
            return true;
        }
        if (deskState.hasOutlet()) {
            deskMutationRepository.applyReportState(deskId, ReportableDeskStatus.MAINTENANCE, now);
        } else {
            adminRepository.updateNoOutletDeskStatus(deskId, DeskStatus.MAINTENANCE, now);
        }
        return true;
    }

    private boolean reevaluateCrowdOverride(
            long deskId,
            DeskMutationRepository.DeskLockState deskState,
            Instant now
    ) {
        ReportableDeskStatus overrideStatus = ReportableDeskStatus.valueOf(deskState.crowdOverrideStatus());
        Instant cutoff = now.minusSeconds(outletProperties.consensusWindowMinutes() * SECONDS_PER_MINUTE);
        int remainingOverrideReporters = deskMutationRepository.countRecentDistinctOpenReporters(
                deskId,
                overrideStatus,
                cutoff,
                now
        );
        if (remainingOverrideReporters >= outletProperties.reportConsensusThreshold()) {
            ensureCrowdOverrideExpiry(deskId, now);
            return false;
        }
        if (deskState.hasOutlet() && deskMutationRepository.findActiveHolderByDeskId(deskId).isEmpty()) {
            deskMutationRepository.clearCrowdOverrideToAvailable(deskId, now);
            return true;
        }
        deskMutationRepository.clearCrowdOverrideMetadata(deskId);
        return false;
    }

    private void ensureCrowdOverrideExpiry(long deskId, Instant now) {
        Instant fallbackExpiry = now.plusSeconds(
                outletProperties.crowdOverrideTtlMinutes() * SECONDS_PER_MINUTE
        );
        deskMutationRepository.ensureCrowdOverrideExpiry(deskId, now, fallbackExpiry);
    }

    private String resolveTargetStudentCode(
            AppUserEntity existing,
            String targetRole,
            String requestedStudentCode
    ) {
        if (!TokenService.ROLE_STUDENT.equals(targetRole)) {
            if (InputGuards.trimToNull(requestedStudentCode) != null) {
                throw new BadRequestException(
                        "Only ROLE_STUDENT accounts may specify studentCode.",
                        List.of(new FieldViolation(FIELD_STUDENT_CODE, "must be null for non-student role"))
                );
            }
            return null;
        }
        return requestedStudentCode != null ? InputGuards.trimToNull(requestedStudentCode) : existing.getStudentCode();
    }

    private Long resolveTargetCounterId(
            AppUserEntity existing,
            String targetRole,
            Long requestedCounterId,
            String requestedCounterCode
    ) {
        if (!TokenService.ROLE_STAFF.equals(targetRole)) {
            if (requestedCounterId != null || InputGuards.trimToNull(requestedCounterCode) != null) {
                throw new BadRequestException(
                        "Only ROLE_STAFF accounts may specify a lending counter.",
                        List.of(new FieldViolation(FIELD_COUNTER_ID, "must be null for non-staff role"))
                );
            }
            return null;
        }
        Long resolved = resolveCounterId(requestedCounterId, requestedCounterCode);
        return resolved != null ? resolved : existing.getAssignedCounterId();
    }

    private Long resolveCounterId(Long counterId, String counterCode) {
        String trimmedCode = InputGuards.trimToNull(counterCode);
        if (counterId != null) {
            if (!adminRepository.counterExists(counterId)) {
                throw new ResourceNotFoundException("Counter not found: " + counterId);
            }
            if (trimmedCode != null) {
                Long codeCounterId = adminRepository.findCounterIdByCode(trimmedCode.toUpperCase(Locale.ROOT))
                        .orElseThrow(() -> new ResourceNotFoundException("Counter not found: " + trimmedCode));
                if (!counterId.equals(codeCounterId)) {
                    throw new BadRequestException(
                            "counterId does not match counterCode.",
                            List.of(new FieldViolation(FIELD_COUNTER_ID, "conflicts with counterCode"))
                    );
                }
            }
            return counterId;
        }
        if (trimmedCode != null) {
            return adminRepository.findCounterIdByCode(trimmedCode.toUpperCase(Locale.ROOT))
                    .orElseThrow(() -> new ResourceNotFoundException("Counter not found: " + trimmedCode));
        }
        return null;
    }

    private void validateRoleFieldConsistency(String dbRole, String studentCode, Long counterId) {
        if (TokenService.ROLE_STUDENT.equals(dbRole)) {
            if (studentCode == null || studentCode.isBlank()) {
                throw new BadRequestException(
                        "studentCode is required for STUDENT accounts.",
                        List.of(new FieldViolation(FIELD_STUDENT_CODE, "required for STUDENT role"))
                );
            }
            if (counterId != null) {
                throw new BadRequestException(
                        "STUDENT accounts cannot be assigned a counter.",
                        List.of(new FieldViolation(FIELD_COUNTER_ID, "not permitted for STUDENT role"))
                );
            }
            return;
        }
        if (TokenService.ROLE_STAFF.equals(dbRole)) {
            if (studentCode != null) {
                throw new BadRequestException(
                        "STAFF accounts cannot specify studentCode.",
                        List.of(new FieldViolation(FIELD_STUDENT_CODE, "not permitted for STAFF role"))
                );
            }
            return;
        }
        if (studentCode != null || counterId != null) {
            throw new BadRequestException(
                    "ADMIN accounts cannot specify studentCode or counterId.",
                    List.of(new FieldViolation(FIELD_ROLE, "ADMIN cannot bind studentCode or counterId"))
            );
        }
    }

    private String normalizeRole(String rawRole) {
        if (rawRole == null || rawRole.isBlank()) {
            throw new BadRequestException(
                    "Role is required.",
                    List.of(new FieldViolation(FIELD_ROLE, "must be STUDENT, STAFF, or ADMIN"))
            );
        }
        String upper = rawRole.trim().toUpperCase(Locale.ROOT);
        return switch (upper) {
            case "STUDENT", TokenService.ROLE_STUDENT -> TokenService.ROLE_STUDENT;
            case "STAFF", TokenService.ROLE_STAFF -> TokenService.ROLE_STAFF;
            case "ADMIN", TokenService.ROLE_ADMIN -> TokenService.ROLE_ADMIN;
            default -> throw new BadRequestException(
                    "Unsupported role: " + rawRole,
                    List.of(new FieldViolation(FIELD_ROLE, "must be STUDENT, STAFF, or ADMIN"))
            );
        };
    }

    private void validateBuildingPatchRequest(AdminBuildingPatchRequest request) {
        if (request.powerLinkEnabled() == null
                && request.nameVi() == null
                && request.nameEn() == null
                && request.nameJa() == null
                && request.architecturalCues() == null) {
            throw new BadRequestException(
                    "At least one building field must be provided.",
                    List.of(new FieldViolation("request", "must provide at least one field to update"))
            );
        }
        InputGuards.rejectNullBytes("nameVi", request.nameVi());
        InputGuards.rejectNullBytes("nameEn", request.nameEn());
        InputGuards.rejectNullBytes("nameJa", request.nameJa());
        InputGuards.rejectNullBytes("architecturalCues", request.architecturalCues());
        rejectIfBlank(request.nameVi(), "nameVi");
        rejectIfBlank(request.nameEn(), "nameEn");
        rejectIfBlank(request.nameJa(), "nameJa");
        rejectIfBlank(request.architecturalCues(), "architecturalCues");
    }

    private String normalizeAndValidateDisplayName(String rawDisplayName) {
        String trimmed = rawDisplayName == null ? "" : rawDisplayName.trim();
        if (trimmed.isEmpty()) {
            throw new BadRequestException(
                    "Display name must not be blank.",
                    List.of(new FieldViolation(FIELD_DISPLAY_NAME, MSG_MUST_NOT_BE_BLANK))
            );
        }
        if (trimmed.length() < MIN_DISPLAY_NAME_LENGTH || trimmed.length() > MAX_DISPLAY_NAME_LENGTH) {
            throw new BadRequestException(
                    "Display name must be between 2 and 120 characters.",
                    List.of(new FieldViolation(FIELD_DISPLAY_NAME, "must be 2-120 characters"))
            );
        }
        return trimmed;
    }

    private void rejectIfBlank(String value, String fieldName) {
        if (value != null && value.isBlank()) {
            throw new BadRequestException(
                    fieldName + " must not be blank.",
                    List.of(new FieldViolation(fieldName, MSG_MUST_NOT_BE_BLANK))
            );
        }
    }

    @Transactional(readOnly = true)
    public LendingSettingsView getLendingSettings() {
        AdminRepository.LendingSettingsRow row = adminRepository.findLendingSettings();
        return toLendingSettingsView(row);
    }

    @Transactional
    public LendingSettingsView patchLendingSettings(
            AdminLendingSettingsPatchRequest request,
            String adminUsername
    ) {
        String actor = requireAdminActor(adminUsername);
        if (request.allowWalkInUnregisteredCheckout() == null
                && request.maxLoanDurationMinutes() == null
                && request.loanReminderMinutes() == null
                && request.extensionWindowMinutes() == null) {
            throw new BadRequestException(
                    "At least one lending setting must be provided.",
                    List.of(new FieldViolation("request", "must provide at least one field to update"))
            );
        }
        if (request.maxLoanDurationMinutes() != null
                && request.maxLoanDurationMinutes() % PowerlinkLendingProperties.LOAN_DURATION_STEP_MINUTES != 0) {
            throw new BadRequestException(
                    "maxLoanDurationMinutes must be a multiple of 30.",
                    List.of(new FieldViolation("maxLoanDurationMinutes", "must be a multiple of 30"))
            );
        }
        Instant now = Instant.now(clock);
        AdminRepository.LendingSettingsRow row = adminRepository.updateLendingSettings(
                request.allowWalkInUnregisteredCheckout(),
                request.maxLoanDurationMinutes(),
                request.loanReminderMinutes(),
                request.extensionWindowMinutes(),
                actor,
                now
        );
        log.info("AUDIT admin={} action=PATCH_LENDING_SETTINGS allowWalkInUnregisteredCheckout={} "
                        + "maxLoanDurationMinutes={} loanReminderMinutes={} extensionWindowMinutes={}",
                actor,
                row.allowWalkInUnregisteredCheckout(),
                row.maxLoanDurationMinutes(),
                row.loanReminderMinutes(),
                row.extensionWindowMinutes());
        return toLendingSettingsView(row);
    }

    private LendingSettingsView toLendingSettingsView(AdminRepository.LendingSettingsRow row) {
        int effectiveMaxDuration = PowerlinkLendingProperties.snapLoanDurationMinutes(
                Math.min(row.maxLoanDurationMinutes(), lendingProperties.maxLoanDurationMinutes())
        );
        return new LendingSettingsView(
                row.allowWalkInUnregisteredCheckout(),
                lendingProperties.maxRestockDelta(),
                effectiveMaxDuration,
                row.loanReminderMinutes(),
                row.extensionWindowMinutes(),
                row.updatedBy(),
                row.updatedAt()
        );
    }

    private static String requireAdminActor(String adminUsername) {
        InputGuards.rejectNullBytes("adminUsername", adminUsername);
        String trimmed = InputGuards.trimToNull(adminUsername);
        if (trimmed == null) {
            throw new UnauthorizedStaffException("Admin authentication required.");
        }
        return trimmed;
    }
}
