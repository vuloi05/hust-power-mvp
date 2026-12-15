"""Server-owned deterministic loop clock for synchronized video and inference playback."""

from collections.abc import Callable
from datetime import UTC, datetime


class ServerLoopClock:
    """Computes loop offset and frame index from (now - loopEpochAt) % loopDurationMs."""

    def __init__(
        self,
        *,
        loop_epoch_at: datetime | None = None,
        loop_duration_ms: int = 32800,
        now_fn: Callable[[], datetime] | None = None,
    ) -> None:
        if loop_duration_ms <= 0:
            raise ValueError("loop_duration_ms must be positive")
        self._now_fn: Callable[[], datetime] = now_fn or (lambda: datetime.now(UTC))
        epoch = loop_epoch_at or self._now_fn()
        if epoch.tzinfo is None:
            epoch = epoch.replace(tzinfo=UTC)
        self._loop_epoch_at = epoch.astimezone(UTC)
        self._loop_duration_ms = loop_duration_ms

    @property
    def loop_epoch_at(self) -> datetime:
        return self._loop_epoch_at

    @property
    def loop_duration_ms(self) -> int:
        return self._loop_duration_ms

    def update_duration(self, loop_duration_ms: int) -> None:
        if loop_duration_ms <= 0:
            raise ValueError("loop_duration_ms must be positive")
        self._loop_duration_ms = loop_duration_ms

    def now(self) -> datetime:
        current = self._now_fn()
        if current.tzinfo is None:
            return current.replace(tzinfo=UTC)
        return current.astimezone(UTC)

    def position_ms(self, now: datetime | None = None) -> int:
        current = now or self.now()
        if current.tzinfo is None:
            current = current.replace(tzinfo=UTC)
        delta = current.astimezone(UTC) - self._loop_epoch_at
        delta_ms = (delta.days * 86400 + delta.seconds) * 1000 + (delta.microseconds // 1000)
        return delta_ms % self._loop_duration_ms

    def position_sec(self, now: datetime | None = None) -> float:
        return self.position_ms(now) / 1000.0

    def frame_index(
        self,
        fps: float,
        total_frames: int,
        now: datetime | None = None,
    ) -> int:
        if fps <= 0.0 or total_frames <= 0:
            return 0
        pos_ms = self.position_ms(now)
        idx = int((pos_ms * fps) / 1000.0)
        return min(max(idx, 0), total_frames - 1)
