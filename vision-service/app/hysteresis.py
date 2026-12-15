"""Desk ROI geometry, calibration YAML loading, and temporal hysteresis tracker."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import yaml

from app.detector import Detection

VisionStatus = Literal["OCCUPIED", "FREE", "UNKNOWN", "UNMONITORED"]


@dataclass(frozen=True, slots=True)
class DeskPolygonConfig:
    """Normalized [0..1] polygon for a single monitored desk."""

    desk_code: str
    polygon: tuple[tuple[float, float], ...]


@dataclass(frozen=True, slots=True)
class RoomCalibration:
    """Calibration configuration for one room camera."""

    room_code: str
    camera_code: str
    source_kind: str
    occupied_confirm_sec: float
    free_confirm_sec: float
    person_confidence_threshold: float
    min_bbox_iou: float
    stale_frame_timeout_sec: float
    desks: tuple[DeskPolygonConfig, ...]


@dataclass(frozen=True, slots=True)
class DeskStateSnapshot:
    """Current hysteresis-filtered occupancy state of a calibrated desk."""

    desk_code: str
    vision_status: VisionStatus
    confidence: float | None
    polygon: tuple[tuple[float, float], ...]


@dataclass(slots=True)
class _DeskTrackerEntry:
    config: DeskPolygonConfig
    vision_status: VisionStatus = "UNKNOWN"
    confidence: float | None = None
    candidate_status: Literal["OCCUPIED", "FREE", "UNKNOWN"] | None = None
    candidate_since: datetime | None = None


def load_calibration(path: Path) -> RoomCalibration:
    """Load and validate normalized desk polygon calibration YAML."""
    raw: Any = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Calibration file must contain a YAML mapping: {path}")

    desks_raw = raw.get("desks", [])
    if not isinstance(desks_raw, list):
        raise ValueError("Calibration 'desks' must be a list")

    desks: list[DeskPolygonConfig] = []
    seen_codes: set[str] = set()
    for item in desks_raw:
        if not isinstance(item, dict):
            raise ValueError("Each desk calibration entry must be a mapping")
        desk_code = str(item["desk_code"]).strip()
        if not desk_code or desk_code in seen_codes:
            raise ValueError(f"Invalid or duplicate desk_code: {desk_code!r}")
        seen_codes.add(desk_code)

        raw_poly = item.get("polygon", [])
        if not isinstance(raw_poly, list) or len(raw_poly) < 3:
            raise ValueError(f"Desk {desk_code} polygon must have >= 3 points")
        points: list[tuple[float, float]] = []
        for pt in raw_poly:
            if not isinstance(pt, (list, tuple)) or len(pt) != 2:
                raise ValueError(f"Desk {desk_code} polygon point must have [x, y]")
            px = float(pt[0])
            py = float(pt[1])
            if not (0.0 <= px <= 1.0 and 0.0 <= py <= 1.0):
                raise ValueError(f"Desk {desk_code} point ({px}, {py}) outside [0..1]")
            points.append((px, py))
        desks.append(DeskPolygonConfig(desk_code=desk_code, polygon=tuple(points)))

    return RoomCalibration(
        room_code=str(raw["room_code"]).strip(),
        camera_code=str(raw["camera_code"]).strip(),
        source_kind=str(raw.get("source_kind", "DEMO")).strip().upper(),
        occupied_confirm_sec=float(raw.get("occupied_confirm_sec", 3.0)),
        free_confirm_sec=float(raw.get("free_confirm_sec", 6.0)),
        person_confidence_threshold=float(raw.get("person_confidence_threshold", 0.30)),
        min_bbox_iou=float(raw.get("min_bbox_iou", 0.12)),
        stale_frame_timeout_sec=float(raw.get("stale_frame_timeout_sec", 10.0)),
        desks=tuple(desks),
    )


def point_in_polygon(px: float, py: float, polygon: Sequence[tuple[float, float]]) -> bool:
    """Ray-casting point-in-polygon check on normalized coordinates."""
    if len(polygon) < 3:
        return False
    inside = False
    n = len(polygon)
    j = n - 1
    for i in range(n):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        # Treat exact vertex/edge hits deterministically as inside when collinear on segment
        min_x, max_x = min(xi, xj), max(xi, xj)
        min_y, max_y = min(yi, yj), max(yi, yj)
        if min_x <= px <= max_x and min_y <= py <= max_y:
            cross = (px - xi) * (yj - yi) - (py - yi) * (xj - xi)
            if abs(cross) <= 1e-9:
                return True
        intersects = ((yi > py) != (yj > py)) and (
            px < (xj - xi) * (py - yi) / ((yj - yi) if (yj - yi) != 0.0 else 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def polygon_to_bbox(polygon: Sequence[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [pt[0] for pt in polygon]
    ys = [pt[1] for pt in polygon]
    return (min(xs), min(ys), max(xs), max(ys))


def bbox_iou(
    box_a: tuple[float, float, float, float],
    box_b: tuple[float, float, float, float],
) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    if union <= 0.0:
        return 0.0
    return inter / union


def person_matches_desk(
    det: Detection,
    desk: DeskPolygonConfig,
    *,
    min_bbox_iou: float,
) -> bool:
    """Match a person detection against a desk ROI using anchor points or bbox IoU."""
    cx = (det.x1 + det.x2) / 2.0
    cy = (det.y1 + det.y2) / 2.0
    torso_y = det.y1 + 0.72 * (det.y2 - det.y1)
    if point_in_polygon(cx, cy, desk.polygon) or point_in_polygon(cx, torso_y, desk.polygon):
        return True
    desk_box = polygon_to_bbox(desk.polygon)
    return bbox_iou((det.x1, det.y1, det.x2, det.y2), desk_box) >= min_bbox_iou


class DeskHysteresisTracker:
    """Temporal hysteresis filter preventing passer-by flicker and fail-safe UNKNOWN fallback."""

    def __init__(
        self,
        calibration: RoomCalibration,
        *,
        now_fn: Callable[[], datetime] | None = None,
    ) -> None:
        self._calibration = calibration
        self._now_fn: Callable[[], datetime] = now_fn or (lambda: datetime.now(UTC))
        self._entries: list[_DeskTrackerEntry] = [
            _DeskTrackerEntry(config=desk) for desk in calibration.desks
        ]
        self._last_valid_frame_at: datetime | None = None

    def snapshots(self) -> list[DeskStateSnapshot]:
        return [
            DeskStateSnapshot(
                desk_code=entry.config.desk_code,
                vision_status=entry.vision_status,
                confidence=entry.confidence,
                polygon=entry.config.polygon,
            )
            for entry in self._entries
        ]

    def _force_unknown(self) -> tuple[list[DeskStateSnapshot], bool]:
        changed = False
        for entry in self._entries:
            if entry.vision_status != "UNKNOWN" or entry.confidence is not None:
                entry.vision_status = "UNKNOWN"
                entry.confidence = None
                changed = True
            entry.candidate_status = None
            entry.candidate_since = None
        return self.snapshots(), changed

    def update(
        self,
        detections: Sequence[Detection] | None,
        *,
        frame_available: bool,
        source_allowed: bool,
        detector_ready: bool,
        observed_at: datetime | None = None,
    ) -> tuple[list[DeskStateSnapshot], bool]:
        now = observed_at or self._now_fn()
        if now.tzinfo is None:
            now = now.replace(tzinfo=UTC)
        now = now.astimezone(UTC)

        # Fail closed immediately whenever source is disallowed or detector cannot run.
        if not source_allowed or not detector_ready:
            return self._force_unknown()

        if not frame_available or detections is None:
            if self._last_valid_frame_at is None:
                return self._force_unknown()
            elapsed_since_valid = (now - self._last_valid_frame_at).total_seconds()
            if elapsed_since_valid >= self._calibration.stale_frame_timeout_sec:
                return self._force_unknown()
            return self.snapshots(), False

        self._last_valid_frame_at = now
        threshold = self._calibration.person_confidence_threshold
        person_detections = [d for d in detections if d.class_id == 0 and d.confidence > 0.0]

        changed = False
        for entry in self._entries:
            matched_confs = [
                det.confidence
                for det in person_detections
                if person_matches_desk(
                    det,
                    entry.config,
                    min_bbox_iou=self._calibration.min_bbox_iou,
                )
            ]
            strong_confs = [c for c in matched_confs if c >= threshold]
            raw_signal: Literal["OCCUPIED", "FREE", "UNKNOWN"]
            if strong_confs:
                raw_signal = "OCCUPIED"
                best_conf: float | None = round(max(strong_confs), 3)
            elif matched_confs:
                # Overlapping person bbox below confidence threshold must yield UNKNOWN, never FREE.
                raw_signal = "UNKNOWN"
                best_conf = None
            else:
                raw_signal = "FREE"
                best_conf = None

            if entry.vision_status == raw_signal:
                entry.candidate_status = None
                entry.candidate_since = None
                entry.confidence = best_conf
                continue

            if entry.candidate_status != raw_signal or entry.candidate_since is None:
                entry.candidate_status = raw_signal
                entry.candidate_since = now

            hold_sec = (now - entry.candidate_since).total_seconds()
            required_sec = (
                self._calibration.occupied_confirm_sec
                if raw_signal == "OCCUPIED"
                else self._calibration.free_confirm_sec
            )
            if hold_sec >= required_sec:
                entry.vision_status = raw_signal
                entry.confidence = best_conf
                entry.candidate_status = None
                entry.candidate_since = None
                changed = True

        return self.snapshots(), changed
