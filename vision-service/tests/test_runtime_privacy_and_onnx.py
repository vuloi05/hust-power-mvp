"""Tests for zero runtime frame persistence and optional real D-FINE-N ONNX smoke check."""

import os
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pytest

from app.calibration_debug import render_calibration_overlay
from app.config import Settings
from app.detector import Detection, DfineOnnxDetector, FakeDetector
from app.hysteresis import DeskStateSnapshot, load_calibration
from app.loop_clock import ServerLoopClock
from app.main import build_runtime
from app.sources import FrameSample, SourceAdapter
from tests.conftest import MutableClock


def _resolve_optional_model_path() -> Path | None:
    candidates = [
        os.environ.get("VISION_TEST_MODEL_PATH", ""),
        "/assets/dfine_n_coco/model.onnx",
        "/assets/model.onnx",
        str(Path(__file__).resolve().parent.parent / ".local-assets" / "model.onnx"),
    ]
    for raw in candidates:
        if raw and Path(raw).is_file():
            return Path(raw)
    return None


class _InMemorySource(SourceAdapter):
    def __init__(self, frame_bgr: np.ndarray) -> None:
        self._frame = frame_bgr

    @property
    def source_kind(self) -> str:
        return "DEMO"

    @property
    def blur_active(self) -> bool:
        return False

    def is_pixel_stream_allowed(self) -> bool:
        return True

    def get_video_duration_ms(self) -> int | None:
        return 32800

    def read_aligned_frame(self, clock: ServerLoopClock) -> FrameSample:
        now = clock.now()
        return FrameSample(
            frame_bgr=self._frame,
            observed_at=now,
            loop_position_ms=clock.position_ms(now),
            frame_index=0,
            available=True,
        )

    def close(self) -> None:
        return None


async def test_zero_frame_persistence_during_runtime_and_overlay(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    repo_calibration_path: Path,
) -> None:
    monkeypatch.chdir(tmp_path)
    calibration = load_calibration(repo_calibration_path)
    frame = np.zeros((360, 640, 3), dtype=np.uint8)

    overlay = render_calibration_overlay(
        frame,
        calibration,
        {
            "A1": DeskStateSnapshot(
                desk_code="A1",
                vision_status="OCCUPIED",
                confidence=0.91,
                polygon=calibration.desks[0].polygon,
            )
        },
    )
    assert overlay.shape == frame.shape
    assert not np.array_equal(overlay, frame)

    clock_state = MutableClock(datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC))
    clock = ServerLoopClock(loop_duration_ms=32800, now_fn=clock_state.now)
    cfg = Settings(
        VISION_CALIBRATION_PATH=str(repo_calibration_path),
        VISION_DETECTOR_MODE="fake",
        VISION_BACKGROUND_LOOP_ENABLED=False,
    )
    fake_det = FakeDetector([Detection(x1=0.15, y1=0.60, x2=0.35, y2=0.88, confidence=0.90)])
    runtime = build_runtime(
        cfg,
        detector=fake_det,
        source=_InMemorySource(frame),
        clock=clock,
    )
    await runtime.step_once()
    clock_state.advance(seconds=3.5)
    await runtime.step_once()

    created_files = list(tmp_path.rglob("*"))
    assert created_files == []


_REAL_MODEL_PATH = _resolve_optional_model_path()


@pytest.mark.skipif(_REAL_MODEL_PATH is None, reason="Real D-FINE-N model.onnx not mounted")
def test_real_dfine_onnx_smoke_check() -> None:
    assert _REAL_MODEL_PATH is not None
    detector = DfineOnnxDetector(_REAL_MODEL_PATH)
    assert detector.is_ready is True
    blank_bgr = np.zeros((720, 1280, 3), dtype=np.uint8)
    detections = detector.detect_persons(blank_bgr, confidence_threshold=0.30)
    assert isinstance(detections, list)
    for det in detections:
        assert 0.0 <= det.x1 <= det.x2 <= 1.0
        assert 0.0 <= det.y1 <= det.y2 <= 1.0
