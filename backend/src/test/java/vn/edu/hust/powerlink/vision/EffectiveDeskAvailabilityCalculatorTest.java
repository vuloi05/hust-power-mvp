package vn.edu.hust.powerlink.vision;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.outlet.DeskStatus;

class EffectiveDeskAvailabilityCalculatorTest {

    private static final Instant NOW = Instant.parse("2026-12-12T06:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    private final PowerlinkVisionProperties enabledProps = new PowerlinkVisionProperties(
            true,
            "test-secret",
            "http://vision-service:8002",
            15L,
            120L,
            60,
            3,
            300
    );
    private final EffectiveDeskAvailabilityCalculator calculator =
            new EffectiveDeskAvailabilityCalculator(enabledProps, FIXED_CLOCK);

    private final EffectiveDeskAvailabilityCalculator.CameraRuntimeState freshOnlineDemoCamera =
            new EffectiveDeskAvailabilityCalculator.CameraRuntimeState(
                    true,
                    CameraSourceKind.DEMO,
                    CameraHealthStatus.ONLINE,
                    NOW.minusSeconds(5L)
            );

    @Test
    void rule1PreservesMaintenanceAndNoOutletEvenWhenCameraReportsOccupiedOrFree() {
        var freeSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.FREE, NOW, NOW.minusSeconds(300L), null
        );
        var occupiedSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.OCCUPIED, NOW, null, null
        );

        var maint = calculator.evaluate(
                DeskStatus.MAINTENANCE, true, 2, false, null, freshOnlineDemoCamera, freeSnap
        );
        assertThat(maint.effectiveStatus()).isEqualTo(DeskStatus.MAINTENANCE);
        assertThat(maint.effectiveFreePorts()).isZero();
        assertThat(maint.cameraOccupiedBlockingCheckIn()).isFalse();

        var noOutlet = calculator.evaluate(
                DeskStatus.NO_OUTLET, false, 0, false, null, freshOnlineDemoCamera, occupiedSnap
        );
        assertThat(noOutlet.effectiveStatus()).isEqualTo(DeskStatus.NO_OUTLET);
        assertThat(noOutlet.effectiveFreePorts()).isZero();
        assertThat(noOutlet.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);
        assertThat(noOutlet.cameraOccupiedBlockingCheckIn()).isFalse();
    }

    @Test
    void rule2KeepsActiveCheckInAuthoritativeAndFlagsOnlyAfterAdvisoryThreshold() {
        var shortFree = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.FREE, NOW, NOW.minusSeconds(90L), null
        );
        var shortResult = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 1, true, null, freshOnlineDemoCamera, shortFree
        );
        assertThat(shortResult.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(shortResult.effectiveFreePorts()).isEqualTo(1);
        assertThat(shortResult.provenance()).isEqualTo(DeskAvailabilityProvenance.CHECK_IN);
        assertThat(shortResult.advisoryFlag()).isNull();
        assertThat(shortResult.cameraOccupiedBlockingCheckIn()).isFalse();

        var longFree = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.FREE, NOW, NOW.minusSeconds(125L), null
        );
        var longResult = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 1, true, null, freshOnlineDemoCamera, longFree
        );
        assertThat(longResult.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(longResult.provenance()).isEqualTo(DeskAvailabilityProvenance.CHECK_IN);
        assertThat(longResult.advisoryFlag())
                .isEqualTo(EffectiveDeskAvailabilityCalculator.ADVISORY_CHECKED_IN_EMPTY_LONG);
    }

    @Test
    void rule3MarksOccupiedMonitoredDeskAsInUseWithZeroPortsAndBlocksCheckIn() {
        var occupiedSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.OCCUPIED, NOW.minusSeconds(2L), null, null
        );
        var result = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, freshOnlineDemoCamera, occupiedSnap
        );
        assertThat(result.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(result.effectiveFreePorts()).isZero();
        assertThat(result.provenance()).isEqualTo(DeskAvailabilityProvenance.CAMERA);
        assertThat(result.visionStatus()).isEqualTo(VisionDeskStatus.OCCUPIED);
        assertThat(result.cameraOccupiedBlockingCheckIn()).isTrue();
    }

    @Test
    void rule4MarksFreeMonitoredDeskAsAvailableWithDbFreePorts() {
        var freeSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.FREE, NOW.minusSeconds(2L), NOW.minusSeconds(30L), null
        );
        var result = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, freshOnlineDemoCamera, freeSnap
        );
        assertThat(result.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(result.effectiveFreePorts()).isEqualTo(2);
        assertThat(result.provenance()).isEqualTo(DeskAvailabilityProvenance.CAMERA);
        assertThat(result.visionStatus()).isEqualTo(VisionDeskStatus.FREE);
        assertThat(result.cameraOccupiedBlockingCheckIn()).isFalse();
    }

    @Test
    void rule5FallsBackSafelyOnStaleDisabledOfflineNonDemoOrVisionOffWithoutFalseAvailable() {
        var occupiedSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.OCCUPIED, NOW.minusSeconds(20L), null, null
        );
        var freeSnap = new EffectiveDeskAvailabilityCalculator.VisionDeskSnapshot(
                true, VisionDeskStatus.FREE, NOW.minusSeconds(20L), NOW.minusSeconds(60L), null
        );

        var staleCamera = new EffectiveDeskAvailabilityCalculator.CameraRuntimeState(
                true, CameraSourceKind.DEMO, CameraHealthStatus.ONLINE, NOW.minusSeconds(16L)
        );
        var staleResult = calculator.evaluate(
                DeskStatus.IN_USE, true, 0, false, null, staleCamera, freeSnap
        );
        assertThat(staleResult.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(staleResult.effectiveFreePorts()).isZero();
        assertThat(staleResult.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);
        assertThat(staleResult.visionStatus()).isEqualTo(VisionDeskStatus.UNKNOWN);

        var disabledCamera = new EffectiveDeskAvailabilityCalculator.CameraRuntimeState(
                false, CameraSourceKind.DEMO, CameraHealthStatus.DISABLED, NOW.minusSeconds(2L)
        );
        var disabledResult = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, disabledCamera, occupiedSnap
        );
        assertThat(disabledResult.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(disabledResult.effectiveFreePorts()).isEqualTo(2);
        assertThat(disabledResult.cameraOccupiedBlockingCheckIn()).isFalse();

        var nonDemoCamera = new EffectiveDeskAvailabilityCalculator.CameraRuntimeState(
                true, CameraSourceKind.AUTHORIZED_CAMERA, CameraHealthStatus.ONLINE, NOW.minusSeconds(2L)
        );
        var nonDemoResult = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, nonDemoCamera, occupiedSnap
        );
        assertThat(nonDemoResult.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(nonDemoResult.visionStatus()).isEqualTo(VisionDeskStatus.UNKNOWN);
        assertThat(nonDemoResult.cameraOccupiedBlockingCheckIn()).isFalse();

        var disabledFeatureCalc = new EffectiveDeskAvailabilityCalculator(
                new PowerlinkVisionProperties(false, "", "http://vision-service:8002", 15L, 120L, 60, 3, 300),
                FIXED_CLOCK
        );
        var featureOffResult = disabledFeatureCalc.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, freshOnlineDemoCamera, occupiedSnap
        );
        assertThat(featureOffResult.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(featureOffResult.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(featureOffResult.cameraOccupiedBlockingCheckIn()).isFalse();
    }

    @Test
    void handlesMissingVisionRowWithoutCheckInByFallingBackToDbAndUnmonitored() {
        var availableFallback = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 2, false, null, freshOnlineDemoCamera, null
        );
        assertThat(availableFallback.effectiveStatus()).isEqualTo(DeskStatus.AVAILABLE);
        assertThat(availableFallback.effectiveFreePorts()).isEqualTo(2);
        assertThat(availableFallback.provenance()).isEqualTo(DeskAvailabilityProvenance.DEFAULT);
        assertThat(availableFallback.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(availableFallback.visionObservedAt()).isNull();
        assertThat(availableFallback.advisoryFlag()).isNull();
        assertThat(availableFallback.cameraOccupiedBlockingCheckIn()).isFalse();

        var reportFallback = calculator.evaluate(
                DeskStatus.IN_USE, true, 0, false, "IN_USE", freshOnlineDemoCamera, null
        );
        assertThat(reportFallback.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(reportFallback.effectiveFreePorts()).isZero();
        assertThat(reportFallback.provenance()).isEqualTo(DeskAvailabilityProvenance.REPORT);
        assertThat(reportFallback.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(reportFallback.visionObservedAt()).isNull();
        assertThat(reportFallback.advisoryFlag()).isNull();
        assertThat(reportFallback.cameraOccupiedBlockingCheckIn()).isFalse();
    }

    @Test
    void handlesMissingVisionRowWithActiveCheckInWithoutNpe() {
        var result = calculator.evaluate(
                DeskStatus.AVAILABLE, true, 1, true, null, freshOnlineDemoCamera, null
        );
        assertThat(result.effectiveStatus()).isEqualTo(DeskStatus.IN_USE);
        assertThat(result.effectiveFreePorts()).isEqualTo(1);
        assertThat(result.provenance()).isEqualTo(DeskAvailabilityProvenance.CHECK_IN);
        assertThat(result.visionStatus()).isEqualTo(VisionDeskStatus.UNMONITORED);
        assertThat(result.visionObservedAt()).isNull();
        assertThat(result.advisoryFlag()).isNull();
        assertThat(result.cameraOccupiedBlockingCheckIn()).isFalse();
    }
}
