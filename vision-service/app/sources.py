"""Camera/video source adapters with strict fail-closed refusal for non-demo sources."""

import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from app.config import Settings
from app.loop_clock import ServerLoopClock

logger = logging.getLogger("vision.sources")


class SourceAccessDeniedError(RuntimeError):
    """Raised when a non-demo source attempts to expose pixels without verified blur."""


@dataclass(frozen=True, slots=True)
class FrameSample:
    """Single sampled video frame aligned with the server loop clock."""

    frame_bgr: np.ndarray | None
    observed_at: datetime
    loop_position_ms: int
    frame_index: int
    available: bool
    reason: str | None = None


class SourceAdapter(ABC):
    """Abstract video frame source separating DEMO playback from future RTSP/HLS cameras."""

    @property
    @abstractmethod
    def source_kind(self) -> str:
        """Return configured source kind identifier."""

    @property
    @abstractmethod
    def blur_active(self) -> bool:
        """Return whether server-side privacy blur is active."""

    @property
    def asset_error(self) -> str | None:
        """Return clear human-readable asset diagnostic naming configured path when unavailable."""
        return None

    @abstractmethod
    def is_pixel_stream_allowed(self) -> bool:
        """Return True only when pixel streaming/inference is authorized and fail-safe."""

    @abstractmethod
    def get_video_duration_ms(self) -> int | None:
        """Return source duration in milliseconds if known."""

    @abstractmethod
    def read_aligned_frame(self, clock: ServerLoopClock) -> FrameSample:
        """Read the frame aligned to clock without sequential read drift."""

    @abstractmethod
    def close(self) -> None:
        """Release underlying capture handles cleanly."""


class LocalLoopVideoSource(SourceAdapter):
    """Looped local MP4 source aligned to ServerLoopClock via seek/skip."""

    def __init__(self, video_path: Path, *, source_kind: str = "DEMO") -> None:
        self._video_path = video_path
        self._source_kind = source_kind.strip().upper()
        self._capture: cv2.VideoCapture | None = None
        self._fps: float = 0.0
        self._total_frames: int = 0
        self._last_frame_idx: int | None = None
        self._last_frame: np.ndarray | None = None
        self._last_asset_error: str | None = None
        self._logged_asset_error: str | None = None

    @property
    def source_kind(self) -> str:
        return self._source_kind

    @property
    def blur_active(self) -> bool:
        return False

    @property
    def video_path(self) -> Path:
        return self._video_path

    @property
    def asset_error(self) -> str | None:
        if not self.is_pixel_stream_allowed():
            return None
        if not self._video_path.is_file():
            return f"Demo video asset not found at configured VISION_DEMO_VIDEO_PATH: {self._video_path}"
        return self._last_asset_error

    def is_pixel_stream_allowed(self) -> bool:
        return self._source_kind == "DEMO"

    def _record_asset_error(self, message: str) -> None:
        self._last_asset_error = message
        if self._logged_asset_error != message:
            logger.error("[Source] %s", message)
            self._logged_asset_error = message

    def _ensure_open(self) -> bool:
        if not self.is_pixel_stream_allowed():
            return False
        if not self._video_path.is_file():
            self._record_asset_error(
                f"Demo video asset not found at configured VISION_DEMO_VIDEO_PATH: {self._video_path}"
            )
            return False
        if self._capture is not None and self._capture.isOpened():
            self._last_asset_error = None
            return True
        capture = cv2.VideoCapture(str(self._video_path))
        if not capture.isOpened():
            capture.release()
            self._record_asset_error(
                f"Demo video asset unreadable at configured VISION_DEMO_VIDEO_PATH: {self._video_path}"
            )
            return False
        self._capture = capture
        self._fps = float(capture.get(cv2.CAP_PROP_FPS) or 0.0)
        self._total_frames = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        self._last_frame_idx = None
        self._last_frame = None
        self._last_asset_error = None
        self._logged_asset_error = None
        return True

    def get_video_duration_ms(self) -> int | None:
        if not self._ensure_open():
            return None
        if self._fps <= 0.0 or self._total_frames <= 0:
            return None
        return max(1, int(round((self._total_frames / self._fps) * 1000.0)))

    def read_aligned_frame(self, clock: ServerLoopClock) -> FrameSample:
        observed_at = clock.now()
        pos_ms = clock.position_ms(observed_at)
        if not self.is_pixel_stream_allowed():
            raise SourceAccessDeniedError("Non-demo source cannot serve frames without server-side blur")
        if not self._ensure_open() or self._capture is None:
            return FrameSample(
                frame_bgr=None,
                observed_at=observed_at,
                loop_position_ms=pos_ms,
                frame_index=0,
                available=False,
                reason=self.asset_error or "demo_video_unavailable",
            )

        target_idx = clock.frame_index(self._fps, self._total_frames, now=observed_at)
        if self._last_frame_idx == target_idx and self._last_frame is not None:
            return FrameSample(
                frame_bgr=self._last_frame,
                observed_at=observed_at,
                loop_position_ms=pos_ms,
                frame_index=target_idx,
                available=True,
            )

        if self._last_frame_idx is not None and 0 < (target_idx - self._last_frame_idx) <= 4:
            for _ in range(target_idx - self._last_frame_idx - 1):
                self._capture.grab()
        else:
            self._capture.set(cv2.CAP_PROP_POS_FRAMES, float(target_idx))

        ok, frame = self._capture.read()
        if not ok or frame is None:
            self.close()
            return FrameSample(
                frame_bgr=None,
                observed_at=observed_at,
                loop_position_ms=pos_ms,
                frame_index=target_idx,
                available=False,
                reason="frame_decode_failed",
            )

        self._last_frame_idx = target_idx
        self._last_frame = frame
        return FrameSample(
            frame_bgr=frame,
            observed_at=observed_at,
            loop_position_ms=pos_ms,
            frame_index=target_idx,
            available=True,
        )

    def close(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None
        self._last_frame_idx = None
        self._last_frame = None


class RtspHlsSource(SourceAdapter):
    """Fail-closed placeholder for future real camera feeds until server-side blur is verified."""

    def __init__(self, *, source_kind: str = "AUTHORIZED_CAMERA", rtsp_url: str = "") -> None:
        self._source_kind = source_kind.strip().upper()
        # Kept strictly private and never serialized in logs, errors, or HTTP payloads.
        self._rtsp_url = rtsp_url

    def __repr__(self) -> str:
        return f"RtspHlsSource(source_kind={self._source_kind!r}, blur_active=False)"

    @property
    def source_kind(self) -> str:
        return self._source_kind

    @property
    def blur_active(self) -> bool:
        return False

    def is_pixel_stream_allowed(self) -> bool:
        return False

    def get_video_duration_ms(self) -> int | None:
        return None

    def read_aligned_frame(self, clock: ServerLoopClock) -> FrameSample:
        _ = clock
        raise SourceAccessDeniedError(
            "Fail-closed: non-demo camera source refused until server-side blur is verified"
        )

    def close(self) -> None:
        return None


def build_source_adapter(settings: Settings) -> SourceAdapter:
    """Construct the appropriate SourceAdapter, failing closed on any non-DEMO sourceKind."""
    if settings.VISION_SOURCE_KIND == "DEMO":
        return LocalLoopVideoSource(Path(settings.VISION_DEMO_VIDEO_PATH), source_kind="DEMO")
    return RtspHlsSource(
        source_kind=settings.VISION_SOURCE_KIND,
        rtsp_url=settings.VISION_RTSP_URL,
    )
