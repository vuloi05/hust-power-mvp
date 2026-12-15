"""HMAC-SHA256 signing/verification and backend event/heartbeat publisher."""

import hashlib
import hmac
import json
import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import httpx

from app.hysteresis import DeskStateSnapshot

logger = logging.getLogger("vision.publisher")


def sign_vision_request(secret: str, timestamp: str, body: bytes) -> str:
    """Compute HMAC-SHA256 hex digest over '<timestamp>.<body>'."""
    if not secret:
        raise ValueError("Vision HMAC secret must not be empty")
    signing_input = f"{timestamp}.".encode() + body
    return hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).hexdigest()


def verify_vision_signature(
    *,
    secret: str,
    timestamp_header: str | None,
    signature_header: str | None,
    body: bytes,
    now_ms: int,
    max_skew_seconds: int = 30,
) -> bool:
    """Verify X-Vision-Timestamp and X-Vision-Signature in constant time (fail closed)."""
    if not secret.strip():
        return False
    if not timestamp_header or not signature_header:
        return False

    raw_ts = timestamp_header.strip()
    try:
        parsed_ts = int(raw_ts)
    except ValueError:
        return False

    ts_ms = parsed_ts if parsed_ts >= 10**12 else parsed_ts * 1000
    if abs(now_ms - ts_ms) > max_skew_seconds * 1000:
        return False

    provided = signature_header.strip().lower()
    if provided.startswith("sha256="):
        provided = provided[7:]
    if not provided:
        return False

    expected = sign_vision_request(secret, raw_ts, body).lower()
    return hmac.compare_digest(expected, provided)


class VisionPublisher:
    """Publishes signed occupancy transitions and periodic heartbeats to backend."""

    def __init__(
        self,
        *,
        backend_base_url: str,
        hmac_secret: str,
        http_client: httpx.AsyncClient | None = None,
        initial_event_seq: int | None = None,
    ) -> None:
        self._backend_base_url = backend_base_url.rstrip("/")
        self._hmac_secret = hmac_secret
        self._http_client = http_client
        # Seed from UTC epoch ms so container restarts stay ahead of persisted last_event_seq.
        self._event_seq = (
            max(0, initial_event_seq)
            if initial_event_seq is not None
            else max(0, int(datetime.now(UTC).timestamp() * 1000))
        )
        self._warned_missing_secret = False

    @property
    def event_seq(self) -> int:
        return self._event_seq

    def next_event_seq(self) -> int:
        self._event_seq += 1
        return self._event_seq

    def build_events_payload(
        self,
        *,
        camera_code: str,
        observed_at: datetime,
        loop_epoch_at: datetime,
        loop_duration_ms: int,
        snapshots: Sequence[DeskStateSnapshot],
        event_seq: int | None = None,
    ) -> dict[str, Any]:
        seq = event_seq if event_seq is not None else self.next_event_seq()
        return {
            "cameraCode": camera_code,
            "eventSeq": seq,
            "observedAt": observed_at.astimezone(UTC).isoformat(),
            "loopEpochAt": loop_epoch_at.astimezone(UTC).isoformat(),
            "loopDurationMs": loop_duration_ms,
            "items": [
                {
                    "deskCode": snap.desk_code,
                    "visionStatus": snap.vision_status,
                    "confidence": snap.confidence,
                    "polygon": [[round(x, 4), round(y, 4)] for x, y in snap.polygon],
                }
                for snap in snapshots
            ],
        }

    def build_heartbeat_payload(
        self,
        *,
        camera_code: str,
        source_kind: str,
        blur_active: bool,
        observed_at: datetime,
        loop_epoch_at: datetime,
        loop_duration_ms: int,
    ) -> dict[str, Any]:
        return {
            "cameraCode": camera_code,
            "sourceKind": source_kind,
            "blurActive": blur_active,
            "observedAt": observed_at.astimezone(UTC).isoformat(),
            "loopEpochAt": loop_epoch_at.astimezone(UTC).isoformat(),
            "loopDurationMs": loop_duration_ms,
            "eventSeq": self._event_seq,
        }

    async def _post_signed(self, path: str, payload: dict[str, Any], *, now: datetime) -> bool:
        if not self._hmac_secret.strip():
            if not self._warned_missing_secret:
                logger.warning("[Publisher] Vision HMAC secret is empty; skipping backend publish")
                self._warned_missing_secret = True
            return False

        client = self._http_client
        if client is None:
            return False

        body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        ts_ms = str(int(now.astimezone(UTC).timestamp() * 1000))
        sig = sign_vision_request(self._hmac_secret, ts_ms, body)
        url = f"{self._backend_base_url}{path}"
        headers = {
            "Content-Type": "application/json",
            "X-Vision-Timestamp": ts_ms,
            "X-Vision-Signature": sig,
        }
        try:
            resp = await client.post(url, content=body, headers=headers)
            if 200 <= resp.status_code < 300:
                return True
            logger.warning("[Publisher] Backend returned %s for %s", resp.status_code, path)
            return False
        except httpx.HTTPError as exc:
            logger.warning("[Publisher] HTTP error posting to %s: %s", path, type(exc).__name__)
            return False

    async def publish_events(
        self,
        *,
        camera_code: str,
        observed_at: datetime,
        loop_epoch_at: datetime,
        loop_duration_ms: int,
        snapshots: Sequence[DeskStateSnapshot],
    ) -> bool:
        payload = self.build_events_payload(
            camera_code=camera_code,
            observed_at=observed_at,
            loop_epoch_at=loop_epoch_at,
            loop_duration_ms=loop_duration_ms,
            snapshots=snapshots,
        )
        return await self._post_signed("/internal/v1/vision/events", payload, now=observed_at)

    async def publish_heartbeat(
        self,
        *,
        camera_code: str,
        source_kind: str,
        blur_active: bool,
        observed_at: datetime,
        loop_epoch_at: datetime,
        loop_duration_ms: int,
    ) -> bool:
        payload = self.build_heartbeat_payload(
            camera_code=camera_code,
            source_kind=source_kind,
            blur_active=blur_active,
            observed_at=observed_at,
            loop_epoch_at=loop_epoch_at,
            loop_duration_ms=loop_duration_ms,
        )
        return await self._post_signed("/internal/v1/vision/heartbeat", payload, now=observed_at)
