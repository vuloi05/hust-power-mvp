"""Tests for server-owned loop clock, seek alignment, and fail-closed RtspHlsSource."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pytest

from app.config import Settings
from app.loop_clock import ServerLoopClock
from app.sources import (
    LocalLoopVideoSource,
    RtspHlsSource,
    SourceAccessDeniedError,
    build_source_adapter,
)
from tests.conftest import MutableClock


def test_server_loop_clock_modulo_and_frame_index() -> None:
    epoch = datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC)
    clock_state = MutableClock(epoch)
    loop_clock = ServerLoopClock(
        loop_epoch_at=epoch,
        loop_duration_ms=10000,
        now_fn=clock_state.now,
    )

    assert loop_clock.position_ms() == 0
    assert loop_clock.frame_index(fps=30.0, total_frames=300) == 0

    clock_state.advance(seconds=12.5)
    assert loop_clock.position_ms() == 2500
    assert loop_clock.position_sec() == 2.5
    assert loop_clock.frame_index(fps=30.0, total_frames=300) == 75

    clock_state.advance(seconds=7.49)
    assert loop_clock.position_ms() == 9990
    assert loop_clock.frame_index(fps=30.0, total_frames=300) == 299


def test_local_loop_video_source_seeks_to_server_clock(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    demo_file = tmp_path / "demo.mp4"
    demo_file.write_bytes(b"fake-mp4-header")

    set_calls: list[tuple[int, float]] = []

    class FakeCapture:
        def isOpened(self) -> bool:
            return True

        def get(self, prop_id: int) -> float:
            if prop_id == cv2.CAP_PROP_FPS:
                return 30.0
            if prop_id == cv2.CAP_PROP_FRAME_COUNT:
                return 300.0
            return 0.0

        def set(self, prop_id: int, value: float) -> bool:
            set_calls.append((prop_id, value))
            return True

        def grab(self) -> bool:
            return True

        def read(self) -> tuple[bool, np.ndarray]:
            return True, np.zeros((4, 4, 3), dtype=np.uint8)

        def release(self) -> None:
            return None

    monkeypatch.setattr("app.sources.cv2.VideoCapture", lambda _path: FakeCapture())

    epoch = datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC)
    clock_state = MutableClock(epoch)
    loop_clock = ServerLoopClock(loop_epoch_at=epoch, loop_duration_ms=10000, now_fn=clock_state.now)
    source = LocalLoopVideoSource(demo_file, source_kind="DEMO")

    clock_state.advance(seconds=15.0)  # wraps to 5.0s -> frame 150
    sample1 = source.read_aligned_frame(loop_clock)
    assert sample1.available is True
    assert sample1.frame_index == 150
    assert set_calls[-1] == (cv2.CAP_PROP_POS_FRAMES, 150.0)

    clock_state.advance(seconds=2.0)  # jumps +60 frames -> frame 210 via seek, not 60 sequential reads
    sample2 = source.read_aligned_frame(loop_clock)
    assert sample2.available is True
    assert sample2.frame_index == 210
    assert set_calls[-1] == (cv2.CAP_PROP_POS_FRAMES, 210.0)
    source.close()


def test_non_demo_source_refuses_pixels_and_never_leaks_rtsp_url() -> None:
    secret_rtsp = "rtsp://camuser:topsecret@10.20.30.40:554/stream1"
    cfg = Settings(
        VISION_SOURCE_KIND="AUTHORIZED_CAMERA",
        VISION_RTSP_URL=secret_rtsp,
    )
    assert secret_rtsp not in repr(cfg)

    adapter = build_source_adapter(cfg)
    assert isinstance(adapter, RtspHlsSource)
    assert adapter.is_pixel_stream_allowed() is False
    assert adapter.blur_active is False
    assert secret_rtsp not in repr(adapter)

    clock = ServerLoopClock(loop_duration_ms=10000)
    with pytest.raises(SourceAccessDeniedError) as exc_info:
        adapter.read_aligned_frame(clock)
    assert secret_rtsp not in str(exc_info.value)

    missing_path = Path("/nonexistent/missing_demo_clip.mp4")
    missing_demo = LocalLoopVideoSource(missing_path, source_kind="DEMO")
    sample: Any = missing_demo.read_aligned_frame(clock)
    assert sample.available is False
    assert sample.frame_bgr is None
    assert str(missing_path) in (missing_demo.asset_error or "")
    assert str(missing_path) in (sample.reason or "")


def test_settings_blank_asset_paths_fall_back_to_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VISION_DEMO_VIDEO_PATH", "")
    monkeypatch.setenv("VISION_MODEL_PATH", "   \t  ")
    monkeypatch.setenv("VISION_CALIBRATION_PATH", "  ")

    blank_env_cfg = Settings()
    assert blank_env_cfg.VISION_DEMO_VIDEO_PATH == "/assets/airc_smartclass_029_03m32s_05m28s.mp4"
    assert blank_env_cfg.VISION_MODEL_PATH == "/assets/dfine_n_coco/model.onnx"
    assert blank_env_cfg.VISION_CALIBRATION_PATH == "calibration/d4_201.yaml"

    none_cfg = Settings.model_validate(
        {
            "VISION_DEMO_VIDEO_PATH": None,
            "VISION_MODEL_PATH": None,
            "VISION_CALIBRATION_PATH": None,
        }
    )
    assert none_cfg.VISION_DEMO_VIDEO_PATH == "/assets/airc_smartclass_029_03m32s_05m28s.mp4"
    assert none_cfg.VISION_MODEL_PATH == "/assets/dfine_n_coco/model.onnx"
    assert none_cfg.VISION_CALIBRATION_PATH == "calibration/d4_201.yaml"

    override_cfg = Settings(
        VISION_DEMO_VIDEO_PATH="  /assets/custom_room.mp4  ",
        VISION_MODEL_PATH=" /assets/custom_model.onnx ",
        VISION_CALIBRATION_PATH=" /assets/custom_room.yaml ",
    )
    assert override_cfg.VISION_DEMO_VIDEO_PATH == "/assets/custom_room.mp4"
    assert override_cfg.VISION_MODEL_PATH == "/assets/custom_model.onnx"
    assert override_cfg.VISION_CALIBRATION_PATH == "/assets/custom_room.yaml"
