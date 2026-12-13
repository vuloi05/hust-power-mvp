"""Shared deterministic fixtures for vision-service tests (zero sleeps, zero downloads)."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.hysteresis import DeskPolygonConfig, RoomCalibration


class MutableClock:
    """Injected deterministic UTC clock avoiding time.sleep in hysteresis and loop tests."""

    def __init__(self, start: datetime | None = None) -> None:
        self._now = start or datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self._now

    def advance(self, *, seconds: float = 0.0, milliseconds: int = 0) -> datetime:
        self._now = self._now + timedelta(seconds=seconds, milliseconds=milliseconds)
        return self._now


@pytest.fixture
def mutable_clock() -> MutableClock:
    return MutableClock()


@pytest.fixture
def sample_calibration() -> RoomCalibration:
    return RoomCalibration(
        room_code="D4-201",
        camera_code="CAM-D4-201",
        source_kind="DEMO",
        occupied_confirm_sec=3.0,
        free_confirm_sec=6.0,
        person_confidence_threshold=0.30,
        min_bbox_iou=0.12,
        stale_frame_timeout_sec=10.0,
        desks=(
            DeskPolygonConfig(
                desk_code="A1",
                polygon=((0.05, 0.55), (0.45, 0.55), (0.45, 0.95), (0.05, 0.95)),
            ),
            DeskPolygonConfig(
                desk_code="B1",
                polygon=((0.55, 0.55), (0.95, 0.55), (0.95, 0.95), (0.55, 0.95)),
            ),
        ),
    )


@pytest.fixture
def repo_calibration_path() -> Path:
    return Path(__file__).resolve().parent.parent / "calibration" / "d4_201.yaml"
