"""Tests for D4-201 calibration loading, hysteresis, passer-by rejection, and detector math."""

from pathlib import Path

import numpy as np

from app.detector import Detection, DfineOnnxDetector, FakeDetector
from app.hysteresis import DeskHysteresisTracker, RoomCalibration, load_calibration
from tests.conftest import MutableClock


def _person_on_a1(confidence: float = 0.85) -> Detection:
    return Detection(x1=0.15, y1=0.60, x2=0.35, y2=0.88, confidence=confidence, class_id=0)


def _passerby_outside_desks(confidence: float = 0.90) -> Detection:
    return Detection(x1=0.46, y1=0.05, x2=0.54, y2=0.20, confidence=confidence, class_id=0)


def test_d4_201_calibration_maps_valid_seeded_desks_only(repo_calibration_path: Path) -> None:
    cal = load_calibration(repo_calibration_path)
    assert cal.room_code == "D4-201"
    assert cal.camera_code == "CAM-D4-201"
    valid_d4_201_desks = {"A1", "A2", "A3", "A4", "A5", "B1", "B2", "B3", "B4", "B5"}
    calibrated_codes = {desk.desk_code for desk in cal.desks}
    assert calibrated_codes.issubset(valid_d4_201_desks)
    assert len(calibrated_codes) >= 2
    assert len(calibrated_codes) < len(valid_d4_201_desks)
    for desk in cal.desks:
        assert len(desk.polygon) >= 3
        for px, py in desk.polygon:
            assert 0.0 <= px <= 1.0
            assert 0.0 <= py <= 1.0


def test_hysteresis_passerby_rejection_and_sustained_transitions(
    sample_calibration: RoomCalibration,
    mutable_clock: MutableClock,
) -> None:
    tracker = DeskHysteresisTracker(sample_calibration, now_fn=mutable_clock.now)

    # Confirm initial FREE state after free_confirm_sec (6s) of empty desks
    snaps, changed = tracker.update(
        [], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is False
    assert all(s.vision_status == "UNKNOWN" for s in snaps)

    mutable_clock.advance(seconds=6.0)
    snaps, changed = tracker.update(
        [], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is True
    assert {s.desk_code: s.vision_status for s in snaps} == {"A1": "FREE", "B1": "FREE"}

    # Brief passer-by on A1 for 2.0s (< 3.0s occupied_confirm_sec) MUST NOT flip to OCCUPIED
    mutable_clock.advance(seconds=1.0)
    snaps, changed = tracker.update(
        [_person_on_a1(0.88)], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is False
    assert {s.desk_code: s.vision_status for s in snaps} == {"A1": "FREE", "B1": "FREE"}

    mutable_clock.advance(seconds=1.5)
    snaps, changed = tracker.update(
        [_person_on_a1(0.88)], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is False
    assert snaps[0].vision_status == "FREE"

    # Passer-by leaves before 3.0s -> candidate resets; returning briefly stays FREE
    mutable_clock.advance(seconds=0.5)
    snaps, changed = tracker.update(
        [_passerby_outside_desks()], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is False
    assert snaps[0].vision_status == "FREE"

    # Sustained occupancy on A1 for >= 3.0s flips A1 -> OCCUPIED while B1 stays FREE
    mutable_clock.advance(seconds=1.0)
    tracker.update([_person_on_a1(0.82)], frame_available=True, source_allowed=True, detector_ready=True)
    mutable_clock.advance(seconds=3.0)
    snaps, changed = tracker.update(
        [_person_on_a1(0.86)], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is True
    by_code = {s.desk_code: s for s in snaps}
    assert by_code["A1"].vision_status == "OCCUPIED"
    assert by_code["A1"].confidence == 0.86
    assert by_code["B1"].vision_status == "FREE"

    # Brief absence of 4.0s (< 6.0s free_confirm_sec) does NOT flip OCCUPIED -> FREE
    mutable_clock.advance(seconds=1.0)
    tracker.update([], frame_available=True, source_allowed=True, detector_ready=True)
    mutable_clock.advance(seconds=4.0)
    snaps, changed = tracker.update(
        [], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is False
    assert {s.desk_code: s.vision_status for s in snaps} == {"A1": "OCCUPIED", "B1": "FREE"}

    # Sustained absence >= 6.0s flips OCCUPIED -> FREE
    mutable_clock.advance(seconds=2.0)
    snaps, changed = tracker.update(
        [], frame_available=True, source_allowed=True, detector_ready=True
    )
    assert changed is True
    assert {s.desk_code: s.vision_status for s in snaps} == {"A1": "FREE", "B1": "FREE"}


def test_low_confidence_and_stalled_source_yield_unknown_never_free(
    sample_calibration: RoomCalibration,
    mutable_clock: MutableClock,
) -> None:
    tracker = DeskHysteresisTracker(sample_calibration, now_fn=mutable_clock.now)

    # Low-confidence detection over A1 (0.15 < 0.30) must keep A1 UNKNOWN, never FREE
    tracker.update(
        [_person_on_a1(confidence=0.15)],
        frame_available=True,
        source_allowed=True,
        detector_ready=True,
    )
    mutable_clock.advance(seconds=10.0)
    snaps, _ = tracker.update(
        [_person_on_a1(confidence=0.15)],
        frame_available=True,
        source_allowed=True,
        detector_ready=True,
    )
    by_code = {s.desk_code: s.vision_status for s in snaps}
    assert by_code["A1"] == "UNKNOWN"
    assert by_code["B1"] == "FREE"

    # Move B1 to OCCUPIED, then stall source past stale_frame_timeout_sec -> all UNKNOWN, never FREE
    tracker.update(
        [Detection(x1=0.65, y1=0.60, x2=0.85, y2=0.88, confidence=0.90)],
        frame_available=True,
        source_allowed=True,
        detector_ready=True,
    )
    mutable_clock.advance(seconds=3.5)
    tracker.update(
        [Detection(x1=0.65, y1=0.60, x2=0.85, y2=0.88, confidence=0.90)],
        frame_available=True,
        source_allowed=True,
        detector_ready=True,
    )
    assert {s.desk_code: s.vision_status for s in tracker.snapshots()}["B1"] == "OCCUPIED"

    mutable_clock.advance(seconds=10.5)
    snaps, changed = tracker.update(
        None,
        frame_available=False,
        source_allowed=True,
        detector_ready=True,
    )
    assert changed is True
    assert all(s.vision_status == "UNKNOWN" for s in snaps)


def test_dfine_preprocess_postprocess_and_fake_detector() -> None:
    dummy_bgr = np.zeros((480, 640, 3), dtype=np.uint8)
    tensor = DfineOnnxDetector.preprocess(dummy_bgr)
    assert tensor.shape == (1, 3, 640, 640)
    assert tensor.dtype == np.float32

    logits = np.full((1, 300, 80), -10.0, dtype=np.float32)
    pred_boxes = np.zeros((1, 300, 4), dtype=np.float32)
    logits[0, 5, 0] = 2.0  # sigmoid(2.0) ~= 0.8808
    pred_boxes[0, 5] = [0.25, 0.75, 0.20, 0.30]
    logits[0, 6, 0] = -2.0  # sigmoid(-2.0) ~= 0.1192 (filtered out at 0.30)
    pred_boxes[0, 6] = [0.75, 0.75, 0.20, 0.30]

    dets = DfineOnnxDetector.postprocess(logits, pred_boxes, confidence_threshold=0.30)
    assert len(dets) == 1
    assert abs(dets[0].x1 - 0.15) < 1e-5
    assert abs(dets[0].x2 - 0.35) < 1e-5
    assert dets[0].confidence > 0.85

    fake = FakeDetector([_person_on_a1(0.77), _person_on_a1(0.10)])
    assert fake.is_ready is True
    assert len(fake.detect_persons(dummy_bgr, confidence_threshold=0.30)) == 1
