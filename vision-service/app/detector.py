"""Person detector protocol, D-FINE-N ONNX Runtime implementation, and deterministic fake."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import cv2
import numpy as np
import onnxruntime as ort

from app.config import Settings

COCO_PERSON_CLASS_ID = 0
DFINE_INPUT_SIZE = 640


@dataclass(frozen=True, slots=True)
class Detection:
    """Normalized [0..1] xyxy detection bounding box."""

    x1: float
    y1: float
    x2: float
    y2: float
    confidence: float
    class_id: int = COCO_PERSON_CLASS_ID


class Detector(Protocol):
    """Protocol implemented by ONNX and deterministic fake person detectors."""

    @property
    def mode(self) -> str:
        """Detector implementation label."""

    @property
    def is_ready(self) -> bool:
        """Return True if detector can produce valid detections."""

    def detect_persons(
        self,
        frame_bgr: np.ndarray,
        *,
        confidence_threshold: float = 0.25,
    ) -> list[Detection]:
        """Run person detection on a BGR frame and return normalized detections."""


class UnavailableDetector:
    """Fail-closed detector used when ONNX model weights are absent or unloaded."""

    @property
    def mode(self) -> str:
        return "unavailable"

    @property
    def is_ready(self) -> bool:
        return False

    def detect_persons(
        self,
        frame_bgr: np.ndarray,
        *,
        confidence_threshold: float = 0.25,
    ) -> list[Detection]:
        _ = (frame_bgr, confidence_threshold)
        return []


class FakeDetector:
    """Deterministic detector for unit tests and CI without model downloads."""

    def __init__(
        self,
        detections_or_fn: Sequence[Detection] | Callable[[np.ndarray], Sequence[Detection]] = (),
    ) -> None:
        self._detections_or_fn = detections_or_fn

    @property
    def mode(self) -> str:
        return "fake"

    @property
    def is_ready(self) -> bool:
        return True

    def set_detections(self, detections: Sequence[Detection]) -> None:
        self._detections_or_fn = tuple(detections)

    def detect_persons(
        self,
        frame_bgr: np.ndarray,
        *,
        confidence_threshold: float = 0.25,
    ) -> list[Detection]:
        raw = (
            self._detections_or_fn(frame_bgr)
            if callable(self._detections_or_fn)
            else self._detections_or_fn
        )
        return [
            det
            for det in raw
            if det.class_id == COCO_PERSON_CLASS_ID and det.confidence >= confidence_threshold
        ]


class DfineOnnxDetector:
    """ONNX Runtime CPU detector for D-FINE-N (pixel_values [1,3,640,640] -> logits, pred_boxes)."""

    def __init__(
        self,
        model_path: Path,
        *,
        intra_op_threads: int = 2,
        inter_op_threads: int = 1,
    ) -> None:
        if not model_path.is_file():
            raise FileNotFoundError(f"ONNX model not found at {model_path}")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = intra_op_threads
        opts.inter_op_num_threads = inter_op_threads
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self._session = ort.InferenceSession(
            str(model_path),
            sess_options=opts,
            providers=["CPUExecutionProvider"],
        )
        inputs = self._session.get_inputs()
        self._input_name = inputs[0].name if inputs else "pixel_values"

    @property
    def mode(self) -> str:
        return "onnx"

    @property
    def is_ready(self) -> bool:
        return True

    @staticmethod
    def preprocess(frame_bgr: np.ndarray) -> np.ndarray:
        if frame_bgr.ndim != 3 or frame_bgr.shape[2] != 3:
            raise ValueError("Expected BGR image with shape (H, W, 3)")
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        resized = cv2.resize(rgb, (DFINE_INPUT_SIZE, DFINE_INPUT_SIZE), interpolation=cv2.INTER_LINEAR)
        normalized = resized.astype(np.float32) / 255.0
        chw = np.transpose(normalized, (2, 0, 1))
        return np.ascontiguousarray(np.expand_dims(chw, axis=0))

    @staticmethod
    def postprocess(
        logits: np.ndarray,
        pred_boxes: np.ndarray,
        *,
        confidence_threshold: float,
    ) -> list[Detection]:
        person_logits = np.asarray(logits[0, :, COCO_PERSON_CLASS_ID], dtype=np.float32)
        scores = 1.0 / (1.0 + np.exp(-np.clip(person_logits, -60.0, 60.0)))
        boxes = np.asarray(pred_boxes[0], dtype=np.float32)

        detections: list[Detection] = []
        for idx in np.where(scores >= confidence_threshold)[0]:
            cx, cy, bw, bh = (float(v) for v in boxes[idx])
            x1 = max(0.0, min(1.0, cx - bw / 2.0))
            y1 = max(0.0, min(1.0, cy - bh / 2.0))
            x2 = max(0.0, min(1.0, cx + bw / 2.0))
            y2 = max(0.0, min(1.0, cy + bh / 2.0))
            if x2 <= x1 or y2 <= y1:
                continue
            detections.append(
                Detection(
                    x1=x1,
                    y1=y1,
                    x2=x2,
                    y2=y2,
                    confidence=float(scores[idx]),
                    class_id=COCO_PERSON_CLASS_ID,
                )
            )
        detections.sort(key=lambda d: d.confidence, reverse=True)
        return detections

    def detect_persons(
        self,
        frame_bgr: np.ndarray,
        *,
        confidence_threshold: float = 0.25,
    ) -> list[Detection]:
        pixel_values = self.preprocess(frame_bgr)
        outputs = self._session.run(None, {self._input_name: pixel_values})
        logits = np.asarray(outputs[0])
        pred_boxes = np.asarray(outputs[1])
        return self.postprocess(logits, pred_boxes, confidence_threshold=confidence_threshold)


def build_detector(settings: Settings) -> Detector:
    """Create detector according to VISION_DETECTOR_MODE without failing when auto assets are absent."""
    mode = settings.VISION_DETECTOR_MODE
    if mode == "fake":
        return FakeDetector()
    model_path = Path(settings.VISION_MODEL_PATH)
    if mode == "onnx":
        return DfineOnnxDetector(model_path)
    if model_path.is_file():
        return DfineOnnxDetector(model_path)
    return UnavailableDetector()
