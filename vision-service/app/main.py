"""FastAPI entrypoint, fail-closed internal MP4 Range streaming, and inference loop."""

import asyncio
import contextlib
import logging
import re
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.middleware.base import RequestResponseEndpoint

from app.config import Settings, settings
from app.detector import Detector, build_detector
from app.hysteresis import DeskHysteresisTracker, RoomCalibration, load_calibration
from app.loop_clock import ServerLoopClock
from app.publisher import VisionPublisher, verify_vision_signature
from app.sources import (
    LocalLoopVideoSource,
    SourceAccessDeniedError,
    SourceAdapter,
    build_source_adapter,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("vision.main")

_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


class VisionRuntime:
    """Container holding active loop clock, source adapter, detector, tracker, and publisher."""

    def __init__(
        self,
        *,
        cfg: Settings,
        calibration: RoomCalibration,
        source: SourceAdapter,
        detector: Detector,
        clock: ServerLoopClock,
        tracker: DeskHysteresisTracker,
        publisher: VisionPublisher,
    ) -> None:
        self.cfg = cfg
        self.calibration = calibration
        self.source = source
        self.detector = detector
        self.clock = clock
        self.tracker = tracker
        self.publisher = publisher
        self._last_heartbeat_at: datetime | None = None

    async def step_once(self) -> None:
        now = self.clock.now()
        source_allowed = self.source.is_pixel_stream_allowed()
        frame_available = False
        detections = None
        observed_at = now

        if source_allowed and self.detector.is_ready:
            try:
                sample = self.source.read_aligned_frame(self.clock)
                observed_at = sample.observed_at
                frame_available = sample.available
                if sample.available and sample.frame_bgr is not None:
                    detections = self.detector.detect_persons(
                        sample.frame_bgr,
                        confidence_threshold=self.calibration.person_confidence_threshold,
                    )
            except SourceAccessDeniedError:
                source_allowed = False
                frame_available = False
                detections = None

        snapshots, changed = self.tracker.update(
            detections,
            frame_available=frame_available,
            source_allowed=source_allowed,
            detector_ready=self.detector.is_ready,
            observed_at=observed_at,
        )

        if changed:
            await self.publisher.publish_events(
                camera_code=self.calibration.camera_code,
                observed_at=observed_at,
                loop_epoch_at=self.clock.loop_epoch_at,
                loop_duration_ms=self.clock.loop_duration_ms,
                snapshots=snapshots,
            )

        if (
            self._last_heartbeat_at is None
            or (now - self._last_heartbeat_at).total_seconds() >= self.cfg.VISION_HEARTBEAT_INTERVAL_SEC
        ):
            await self.publisher.publish_heartbeat(
                camera_code=self.calibration.camera_code,
                source_kind=self.source.source_kind,
                blur_active=self.source.blur_active,
                observed_at=now,
                loop_epoch_at=self.clock.loop_epoch_at,
                loop_duration_ms=self.clock.loop_duration_ms,
            )
            self._last_heartbeat_at = now


def build_runtime(
    cfg: Settings,
    *,
    http_client: httpx.AsyncClient | None = None,
    detector: Detector | None = None,
    source: SourceAdapter | None = None,
    clock: ServerLoopClock | None = None,
) -> VisionRuntime:
    calibration_path = Path(cfg.VISION_CALIBRATION_PATH)
    if not calibration_path.is_file():
        repo_relative = Path(__file__).resolve().parent.parent / cfg.VISION_CALIBRATION_PATH
        if repo_relative.is_file():
            calibration_path = repo_relative
    calibration = load_calibration(calibration_path)
    active_source = source or build_source_adapter(cfg)
    if active_source.asset_error:
        logger.error("[Startup] %s", active_source.asset_error)
    active_detector = detector or build_detector(cfg)
    duration_ms = active_source.get_video_duration_ms() or cfg.VISION_LOOP_DURATION_MS
    active_clock = clock or ServerLoopClock(loop_duration_ms=duration_ms)
    tracker = DeskHysteresisTracker(calibration, now_fn=active_clock.now)
    publisher = VisionPublisher(
        backend_base_url=cfg.BACKEND_BASE_URL,
        hmac_secret=cfg.HUST_POWER_VISION_SECRET,
        http_client=http_client,
    )
    return VisionRuntime(
        cfg=cfg,
        calibration=calibration,
        source=active_source,
        detector=active_detector,
        clock=active_clock,
        tracker=tracker,
        publisher=publisher,
    )


def _parse_byte_range(range_header: str, file_size: int) -> tuple[int, int]:
    match = _RANGE_RE.fullmatch(range_header.strip())
    if not match:
        raise ValueError("Unsupported Range header syntax")
    raw_start, raw_end = match.groups()
    if not raw_start and not raw_end:
        raise ValueError("Empty byte range")
    if file_size <= 0:
        raise ValueError("Empty media file")

    if raw_start and raw_end:
        start = int(raw_start)
        end = min(int(raw_end), file_size - 1)
    elif raw_start:
        start = int(raw_start)
        end = file_size - 1
    else:
        suffix_len = int(raw_end)
        if suffix_len <= 0:
            raise ValueError("Suffix range must be positive")
        start = max(0, file_size - suffix_len)
        end = file_size - 1

    if start < 0 or start >= file_size or end < start:
        raise ValueError("Byte range out of bounds")
    return start, end


def _iter_file_range(path: Path, start: int, end: int, chunk_size: int) -> Iterator[bytes]:
    remaining = end - start + 1
    with path.open("rb") as handle:
        handle.seek(start)
        while remaining > 0:
            data = handle.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


async def _inference_worker(runtime: VisionRuntime) -> None:
    while True:
        try:
            await runtime.step_once()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("[Worker] Step error: %s", type(exc).__name__)
        await asyncio.sleep(runtime.cfg.VISION_SAMPLE_INTERVAL_SEC)


@asynccontextmanager
async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(connect=5.0, read=10.0, write=10.0, pool=5.0),
        follow_redirects=False,
    )
    runtime = build_runtime(settings, http_client=http_client)
    fastapi_app.state.vision_runtime = runtime
    worker_task: asyncio.Task[None] | None = None
    if settings.VISION_BACKGROUND_LOOP_ENABLED:
        worker_task = asyncio.create_task(_inference_worker(runtime))
    try:
        yield
    finally:
        if worker_task is not None:
            worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await worker_task
        runtime.source.close()
        await http_client.aclose()


app = FastAPI(
    title="HustPower Vision Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


@app.middleware("http")
async def apply_security_headers(request: Request, call_next: RequestResponseEndpoint) -> Response:
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def _get_runtime(request: Request) -> VisionRuntime:
    runtime: VisionRuntime | None = getattr(request.app.state, "vision_runtime", None)
    if runtime is None:
        runtime = build_runtime(settings)
        request.app.state.vision_runtime = runtime
    return runtime


@app.get("/api/v1/vision/health")
async def vision_health(request: Request) -> JSONResponse:
    runtime = _get_runtime(request)
    asset_error = runtime.source.asset_error
    source_allowed = runtime.source.is_pixel_stream_allowed()
    payload: dict[str, Any] = {
        "status": "UP",
        "service": "vision-service",
        "cameraCode": runtime.calibration.camera_code,
        "roomCode": runtime.calibration.room_code,
        "sourceKind": runtime.source.source_kind,
        "sourceAllowed": source_allowed,
        "videoAvailable": source_allowed and asset_error is None,
        "videoError": asset_error,
        "blurActive": runtime.source.blur_active,
        "detectorMode": runtime.detector.mode,
        "detectorReady": runtime.detector.is_ready,
        "timestamp": runtime.clock.now().isoformat(),
    }
    return JSONResponse(status_code=200, content=payload)


@app.get("/api/v1/vision/status")
async def vision_status(request: Request) -> JSONResponse:
    runtime = _get_runtime(request)
    now = runtime.clock.now()
    snapshots = runtime.tracker.snapshots()
    asset_error = runtime.source.asset_error
    source_allowed = runtime.source.is_pixel_stream_allowed()
    payload: dict[str, Any] = {
        "roomCode": runtime.calibration.room_code,
        "cameraCode": runtime.calibration.camera_code,
        "sourceKind": runtime.source.source_kind,
        "sourceAllowed": source_allowed,
        "videoAvailable": source_allowed and asset_error is None,
        "videoError": asset_error,
        "blurActive": runtime.source.blur_active,
        "detectorMode": runtime.detector.mode,
        "detectorReady": runtime.detector.is_ready,
        "eventSeq": runtime.publisher.event_seq,
        "loopEpochAt": runtime.clock.loop_epoch_at.isoformat(),
        "loopDurationMs": runtime.clock.loop_duration_ms,
        "loopPositionMs": runtime.clock.position_ms(now),
        "observedAt": now.isoformat(),
        "desks": [
            {
                "deskCode": snap.desk_code,
                "visionStatus": snap.vision_status,
                "confidence": snap.confidence,
                "polygon": [[x, y] for x, y in snap.polygon],
            }
            for snap in snapshots
        ],
    }
    return JSONResponse(status_code=200, content=payload)


@app.get("/internal/v1/stream/{camera_code}")
async def internal_camera_stream(camera_code: str, request: Request) -> Response:
    runtime = _get_runtime(request)
    now_ms = int(runtime.clock.now().timestamp() * 1000)
    if not verify_vision_signature(
        secret=runtime.cfg.HUST_POWER_VISION_SECRET,
        timestamp_header=request.headers.get("x-vision-timestamp"),
        signature_header=request.headers.get("x-vision-signature"),
        body=b"",
        now_ms=now_ms,
        max_skew_seconds=runtime.cfg.VISION_HMAC_MAX_SKEW_SECONDS,
    ):
        raise HTTPException(status_code=401, detail="Invalid or expired vision HMAC signature")

    if camera_code != runtime.calibration.camera_code:
        raise HTTPException(status_code=404, detail="Camera not found")

    if not runtime.source.is_pixel_stream_allowed() or not isinstance(runtime.source, LocalLoopVideoSource):
        raise HTTPException(
            status_code=503,
            detail="Fail-closed: non-demo pixel stream refused until server-side blur is verified",
        )

    video_path = runtime.source.video_path
    if not video_path.is_file():
        raise HTTPException(
            status_code=503,
            detail=f"Demo video asset not found at configured VISION_DEMO_VIDEO_PATH: {video_path}",
        )

    file_size = video_path.stat().st_size
    if file_size <= 0:
        raise HTTPException(status_code=503, detail="Demo video asset is empty")

    range_header = request.headers.get("range")
    chunk_size = runtime.cfg.VISION_STREAM_CHUNK_BYTES

    if range_header:
        try:
            start, end = _parse_byte_range(range_header, file_size)
        except ValueError:
            return Response(
                status_code=416,
                headers={
                    "Content-Range": f"bytes */{file_size}",
                    "Accept-Ranges": "bytes",
                },
            )
        content_length = end - start + 1
        return StreamingResponse(
            _iter_file_range(video_path, start, end, chunk_size),
            status_code=206,
            media_type="video/mp4",
            headers={
                "Accept-Ranges": "bytes",
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Content-Length": str(content_length),
                "Cache-Control": "no-store",
            },
        )

    return StreamingResponse(
        _iter_file_range(video_path, 0, file_size - 1, chunk_size),
        status_code=200,
        media_type="video/mp4",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Length": str(file_size),
            "Cache-Control": "no-store",
        },
    )
