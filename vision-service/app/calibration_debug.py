"""In-memory calibration polygon debug renderer (never persists frames during service runtime)."""

import argparse
from collections.abc import Mapping
from pathlib import Path

import cv2
import numpy as np

from app.hysteresis import DeskStateSnapshot, RoomCalibration, load_calibration

_STATUS_BGR: dict[str, tuple[int, int, int]] = {
    "FREE": (60, 180, 75),
    "OCCUPIED": (40, 60, 220),
    "UNKNOWN": (180, 160, 60),
    "UNMONITORED": (140, 140, 140),
}


def render_calibration_overlay(
    frame_bgr: np.ndarray,
    calibration: RoomCalibration,
    desk_states: Mapping[str, DeskStateSnapshot] | None = None,
) -> np.ndarray:
    """Draw normalized desk polygons and desk codes onto a copy of frame_bgr in memory."""
    if frame_bgr.ndim != 3 or frame_bgr.shape[2] != 3:
        raise ValueError("Expected BGR image with shape (H, W, 3)")
    canvas = frame_bgr.copy()
    height, width = canvas.shape[:2]

    for desk in calibration.desks:
        pts = np.array(
            [[int(round(px * width)), int(round(py * height))] for px, py in desk.polygon],
            dtype=np.int32,
        ).reshape((-1, 1, 2))
        snapshot = desk_states.get(desk.desk_code) if desk_states else None
        status = snapshot.vision_status if snapshot else "UNKNOWN"
        color = _STATUS_BGR.get(status, _STATUS_BGR["UNKNOWN"])
        cv2.polylines(canvas, [pts], isClosed=True, color=color, thickness=2, lineType=cv2.LINE_AA)
        label_x = int(pts[0, 0, 0])
        label_y = max(18, int(pts[0, 0, 1]) - 6)
        label = f"{desk.desk_code}:{status}"
        cv2.putText(
            canvas,
            label,
            (label_x, label_y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            color,
            2,
            cv2.LINE_AA,
        )
    return canvas


def _cli() -> int:
    parser = argparse.ArgumentParser(description="Render offline calibration overlay on one frame.")
    parser.add_argument("--calibration", type=Path, required=True)
    parser.add_argument("--video", type=Path, required=True)
    parser.add_argument("--frame-index", type=int, default=0)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    calibration = load_calibration(args.calibration)
    cap = cv2.VideoCapture(str(args.video))
    if not cap.isOpened():
        raise SystemExit(f"Cannot open video: {args.video}")
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, float(max(0, args.frame_index)))
        ok, frame = cap.read()
        if not ok or frame is None:
            raise SystemExit(f"Failed to read frame {args.frame_index}")
        rendered = render_calibration_overlay(frame, calibration)
        cv2.imwrite(str(args.output), rendered)
        return 0
    finally:
        cap.release()


if __name__ == "__main__":
    raise SystemExit(_cli())
