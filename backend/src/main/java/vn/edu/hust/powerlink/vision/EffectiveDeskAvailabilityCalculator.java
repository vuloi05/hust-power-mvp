package vn.edu.hust.powerlink.vision;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskStatus;

@Component
public class EffectiveDeskAvailabilityCalculator {

    public static final String ADVISORY_CHECKED_IN_EMPTY_LONG = "CHECKED_IN_EMPTY_LONG";

    private final PowerlinkVisionProperties visionProperties;
    private final Clock clock;

    public EffectiveDeskAvailabilityCalculator() {
        this(new PowerlinkVisionProperties(), Clock.systemUTC());
    }

    @Autowired
    public EffectiveDeskAvailabilityCalculator(PowerlinkVisionProperties visionProperties, Clock clock) {
        this.visionProperties = visionProperties != null ? visionProperties : new PowerlinkVisionProperties();
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    /**
     * Evaluates effective desk availability at the current clock instant.
     *
     * @param camera nullable room camera state; {@code null} when the room has no camera
     * @param visionDesk nullable vision snapshot; {@code null} when no {@code vision_desk_states} row exists
     *     for the desk
     */
    public EffectiveDeskState evaluate(
            DeskStatus dbStatus,
            boolean hasOutlet,
            int dbFreePorts,
            boolean hasActiveCheckIn,
            String crowdOverrideStatus,
            CameraRuntimeState camera,
            VisionDeskSnapshot visionDesk
    ) {
        Instant now = Instant.now(clock);
        return evaluateAt(
                dbStatus,
                hasOutlet,
                dbFreePorts,
                hasActiveCheckIn,
                crowdOverrideStatus,
                camera,
                visionDesk,
                now
        );
    }

    /**
     * Evaluates effective desk availability at {@code now} by fusing DB desk state, active check-in,
     * crowd-report override, and optional camera vision snapshot.
     *
     * @param camera nullable room camera state; {@code null} when the room has no camera
     * @param visionDesk nullable vision snapshot; {@code null} when no {@code vision_desk_states} row exists
     *     for the desk
     */
    public EffectiveDeskState evaluateAt(
            DeskStatus dbStatus,
            boolean hasOutlet,
            int dbFreePorts,
            boolean hasActiveCheckIn,
            String crowdOverrideStatus,
            CameraRuntimeState camera,
            VisionDeskSnapshot visionDesk,
            Instant now
    ) {
        boolean cameraFresh = isCameraFreshAndOnline(camera, now);
        VisionDeskStatus reportedVisionStatus = !visionProperties.enabled()
                ? VisionDeskStatus.UNMONITORED
                : effectiveVisionStatus(cameraFresh, visionDesk);
        Instant observedAt = cameraFresh && visionDesk != null ? visionDesk.observedAt() : null;

        // Rule 1: MAINTENANCE and NO_OUTLET are immutable; camera never overwrites them.
        if (!hasOutlet || dbStatus == DeskStatus.NO_OUTLET) {
            return new EffectiveDeskState(
                    DeskStatus.NO_OUTLET,
                    0,
                    DeskAvailabilityProvenance.DEFAULT,
                    reportedVisionStatus,
                    observedAt,
                    null,
                    false
            );
        }
        if (dbStatus == DeskStatus.MAINTENANCE) {
            return new EffectiveDeskState(
                    DeskStatus.MAINTENANCE,
                    0,
                    fallbackProvenance(crowdOverrideStatus),
                    reportedVisionStatus,
                    observedAt,
                    null,
                    false
            );
        }

        // Bind non-null monitored snapshot explicitly so flow analysis proves non-nullness in Rules 2-4.
        VisionDeskSnapshot monitoredDesk = cameraFresh && visionDesk != null && visionDesk.monitored()
                ? visionDesk
                : null;

        // Rule 2: Active student check-in session is authoritative; camera FREE past threshold is advisory only.
        if (hasActiveCheckIn) {
            String advisoryFlag = null;
            if (monitoredDesk != null
                    && reportedVisionStatus == VisionDeskStatus.FREE
                    && monitoredDesk.freeSince() != null
                    && Duration.between(monitoredDesk.freeSince(), now).getSeconds()
                    > visionProperties.advisoryEmptySeconds()) {
                advisoryFlag = ADVISORY_CHECKED_IN_EMPTY_LONG;
            } else if (monitoredDesk != null
                    && ADVISORY_CHECKED_IN_EMPTY_LONG.equals(monitoredDesk.advisoryFlag())) {
                advisoryFlag = ADVISORY_CHECKED_IN_EMPTY_LONG;
            }
            return new EffectiveDeskState(
                    DeskStatus.IN_USE,
                    Math.max(0, dbFreePorts),
                    DeskAvailabilityProvenance.CHECK_IN,
                    reportedVisionStatus,
                    observedAt,
                    advisoryFlag,
                    false
            );
        }

        // Rule 3: Monitored fresh OCCUPIED -> IN_USE / CAMERA / 0 freePorts; blocks check-in with 409.
        if (monitoredDesk != null && reportedVisionStatus == VisionDeskStatus.OCCUPIED) {
            return new EffectiveDeskState(
                    DeskStatus.IN_USE,
                    0,
                    DeskAvailabilityProvenance.CAMERA,
                    VisionDeskStatus.OCCUPIED,
                    observedAt,
                    null,
                    true
            );
        }

        // Rule 4: Monitored fresh FREE -> AVAILABLE / CAMERA / dbFreePorts.
        if (monitoredDesk != null && reportedVisionStatus == VisionDeskStatus.FREE) {
            return new EffectiveDeskState(
                    DeskStatus.AVAILABLE,
                    Math.max(0, dbFreePorts),
                    DeskAvailabilityProvenance.CAMERA,
                    VisionDeskStatus.FREE,
                    observedAt,
                    null,
                    false
            );
        }

        // Rule 5: Disabled, stale (>15s), OFFLINE, UNKNOWN, UNMONITORED, or vision off -> safe fallback to DB.
        int safeFreePorts = (dbStatus == DeskStatus.AVAILABLE || dbStatus == DeskStatus.IN_USE)
                ? Math.max(0, dbFreePorts)
                : 0;
        return new EffectiveDeskState(
                dbStatus,
                safeFreePorts,
                fallbackProvenance(crowdOverrideStatus),
                reportedVisionStatus,
                observedAt,
                null,
                false
        );
    }

    public CameraHealthStatus computeEffectiveHealthStatus(CameraRuntimeState camera, Instant now) {
        if (camera == null) {
            return CameraHealthStatus.OFFLINE;
        }
        if (!camera.enabled()) {
            return CameraHealthStatus.DISABLED;
        }
        if (camera.sourceKind() != CameraSourceKind.DEMO) {
            return CameraHealthStatus.DEGRADED;
        }
        if (camera.lastHeartbeatAt() == null || isHeartbeatStale(camera.lastHeartbeatAt(), now)) {
            return CameraHealthStatus.OFFLINE;
        }
        return camera.healthStatus() == CameraHealthStatus.DEGRADED
                ? CameraHealthStatus.DEGRADED
                : CameraHealthStatus.ONLINE;
    }

    public boolean isCameraFreshAndOnline(CameraRuntimeState camera, Instant now) {
        if (!visionProperties.enabled() || camera == null) {
            return false;
        }
        if (!camera.enabled()
                || camera.sourceKind() != CameraSourceKind.DEMO
                || camera.healthStatus() != CameraHealthStatus.ONLINE
                || camera.lastHeartbeatAt() == null) {
            return false;
        }
        return !isHeartbeatStale(camera.lastHeartbeatAt(), now);
    }

    public boolean isHeartbeatStale(Instant lastHeartbeatAt, Instant now) {
        if (lastHeartbeatAt == null || now == null) {
            return true;
        }
        return lastHeartbeatAt.isBefore(now.minusSeconds(visionProperties.heartbeatStaleSeconds()));
    }

    private static VisionDeskStatus effectiveVisionStatus(boolean cameraFresh, VisionDeskSnapshot visionDesk) {
        if (visionDesk == null || !visionDesk.monitored()) {
            return VisionDeskStatus.UNMONITORED;
        }
        if (!cameraFresh) {
            return VisionDeskStatus.UNKNOWN;
        }
        return visionDesk.visionStatus();
    }

    private static DeskAvailabilityProvenance fallbackProvenance(String crowdOverrideStatus) {
        return crowdOverrideStatus != null && !crowdOverrideStatus.isBlank()
                ? DeskAvailabilityProvenance.REPORT
                : DeskAvailabilityProvenance.DEFAULT;
    }

    public record CameraRuntimeState(
            boolean enabled,
            CameraSourceKind sourceKind,
            CameraHealthStatus healthStatus,
            Instant lastHeartbeatAt
    ) {
    }

    public record VisionDeskSnapshot(
            boolean monitored,
            VisionDeskStatus visionStatus,
            Instant observedAt,
            Instant freeSince,
            String advisoryFlag
    ) {
    }

    public record EffectiveDeskState(
            DeskStatus effectiveStatus,
            int effectiveFreePorts,
            DeskAvailabilityProvenance provenance,
            VisionDeskStatus visionStatus,
            Instant visionObservedAt,
            String advisoryFlag,
            boolean cameraOccupiedBlockingCheckIn
    ) {
    }
}
