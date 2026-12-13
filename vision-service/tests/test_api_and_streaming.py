"""Tests for HMAC signing/verification, Range 206 streaming, and fail-closed API behavior."""

import logging
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

from app.config import Settings
from app.detector import FakeDetector
from app.hysteresis import DeskStateSnapshot
from app.loop_clock import ServerLoopClock
from app.main import app, build_runtime
from app.publisher import VisionPublisher, sign_vision_request, verify_vision_signature
from tests.conftest import MutableClock

TEST_VISION_SECRET = "vision-hmac-test-secret-32-chars-min"


def _signed_headers(secret: str, ts_ms: int, body: bytes = b"") -> dict[str, str]:
    ts = str(ts_ms)
    sig = sign_vision_request(secret, ts, body)
    return {
        "X-Vision-Timestamp": ts,
        "X-Vision-Signature": sig,
    }


def test_hmac_signing_and_skew_verification() -> None:
    now_ms = 1_765_500_000_000
    body = b'{"cameraCode":"CAM-D4-201"}'
    ts = str(now_ms)
    sig = sign_vision_request(TEST_VISION_SECRET, ts, body)

    assert (
        verify_vision_signature(
            secret=TEST_VISION_SECRET,
            timestamp_header=ts,
            signature_header=sig,
            body=body,
            now_ms=now_ms,
        )
        is True
    )
    assert (
        verify_vision_signature(
            secret=TEST_VISION_SECRET,
            timestamp_header=str(now_ms - 31_000),
            signature_header=sign_vision_request(TEST_VISION_SECRET, str(now_ms - 31_000), body),
            body=body,
            now_ms=now_ms,
            max_skew_seconds=30,
        )
        is False
    )
    assert (
        verify_vision_signature(
            secret="",
            timestamp_header=ts,
            signature_header=sig,
            body=body,
            now_ms=now_ms,
        )
        is False
    )
    assert (
        verify_vision_signature(
            secret=TEST_VISION_SECRET,
            timestamp_header=ts,
            signature_header="0" * 64,
            body=body,
            now_ms=now_ms,
        )
        is False
    )


async def test_publisher_events_and_heartbeat_include_loop_clock_and_hmac() -> None:
    captured: list[tuple[str, bytes, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append((request.url.path, request.content, dict(request.headers)))
        return httpx.Response(200, json={"applied": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        pub = VisionPublisher(
            backend_base_url="http://backend:8080",
            hmac_secret=TEST_VISION_SECRET,
            http_client=client,
        )
        epoch = datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC)
        obs = datetime(2026, 12, 12, 8, 0, 5, tzinfo=UTC)
        ok_hb = await pub.publish_heartbeat(
            camera_code="CAM-D4-201",
            source_kind="DEMO",
            blur_active=False,
            observed_at=obs,
            loop_epoch_at=epoch,
            loop_duration_ms=32800,
        )
        ok_ev = await pub.publish_events(
            camera_code="CAM-D4-201",
            observed_at=obs,
            loop_epoch_at=epoch,
            loop_duration_ms=32800,
            snapshots=[
                DeskStateSnapshot(
                    desk_code="A1",
                    vision_status="OCCUPIED",
                    confidence=0.88,
                    polygon=((0.1, 0.1), (0.2, 0.1), (0.2, 0.2)),
                )
            ],
        )

    assert ok_hb is True and ok_ev is True
    assert len(captured) == 2
    assert captured[0][0] == "/internal/v1/vision/heartbeat"
    assert captured[1][0] == "/internal/v1/vision/events"
    for _path, raw_body, headers in captured:
        assert (
            verify_vision_signature(
                secret=TEST_VISION_SECRET,
                timestamp_header=headers["x-vision-timestamp"],
                signature_header=headers["x-vision-signature"],
                body=raw_body,
                now_ms=int(obs.timestamp() * 1000),
            )
            is True
        )


async def test_stream_endpoint_hmac_range_206_and_missing_demo_503(
    tmp_path: Path,
    repo_calibration_path: Path,
) -> None:
    demo_video = tmp_path / "demo.mp4"
    payload = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    demo_video.write_bytes(payload)

    clock_state = MutableClock(datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC))
    clock = ServerLoopClock(loop_duration_ms=32800, now_fn=clock_state.now)
    cfg = Settings(
        HUST_POWER_VISION_SECRET=TEST_VISION_SECRET,
        VISION_SOURCE_KIND="DEMO",
        VISION_DEMO_VIDEO_PATH=str(demo_video),
        VISION_CALIBRATION_PATH=str(repo_calibration_path),
        VISION_DETECTOR_MODE="fake",
        VISION_BACKGROUND_LOOP_ENABLED=False,
    )
    runtime = build_runtime(cfg, detector=FakeDetector(), clock=clock)
    app.state.vision_runtime = runtime

    now_ms = int(clock_state.now().timestamp() * 1000)
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Missing HMAC -> 401
            r_unauth = await client.get("/internal/v1/stream/CAM-D4-201")
            assert r_unauth.status_code == 401

            # Expired HMAC -> 401
            r_stale = await client.get(
                "/internal/v1/stream/CAM-D4-201",
                headers=_signed_headers(TEST_VISION_SECRET, now_ms - 45_000),
            )
            assert r_stale.status_code == 401

            # Wrong camera -> 404
            r_missing_cam = await client.get(
                "/internal/v1/stream/CAM-UNKNOWN",
                headers=_signed_headers(TEST_VISION_SECRET, now_ms),
            )
            assert r_missing_cam.status_code == 404

            # Valid Range -> 206 Partial Content
            r_range = await client.get(
                "/internal/v1/stream/CAM-D4-201",
                headers={
                    **_signed_headers(TEST_VISION_SECRET, now_ms),
                    "Range": "bytes=4-15",
                },
            )
            assert r_range.status_code == 206
            assert r_range.content == payload[4:16]
            assert r_range.headers["content-range"] == f"bytes 4-15/{len(payload)}"
            assert r_range.headers["content-type"] == "video/mp4"
            assert r_range.headers["cache-control"] == "no-store"
            assert "content-disposition" not in r_range.headers

            # Out-of-bounds Range -> 416
            r_oob = await client.get(
                "/internal/v1/stream/CAM-D4-201",
                headers={
                    **_signed_headers(TEST_VISION_SECRET, now_ms),
                    "Range": "bytes=999-1000",
                },
            )
            assert r_oob.status_code == 416

            # Missing demo file -> 503 fail-closed naming the configured path
            demo_video.unlink()
            r_missing_health = await client.get("/api/v1/vision/health")
            assert r_missing_health.status_code == 200
            assert r_missing_health.json()["videoAvailable"] is False
            assert str(demo_video) in (r_missing_health.json()["videoError"] or "")
            r_missing_file = await client.get(
                "/internal/v1/stream/CAM-D4-201",
                headers=_signed_headers(TEST_VISION_SECRET, now_ms),
            )
            assert r_missing_file.status_code == 503
            assert str(demo_video) in r_missing_file.json()["detail"]
    finally:
        runtime.source.close()
        app.state.vision_runtime = None


async def test_non_demo_mode_fails_closed_503_unknown_and_never_leaks_rtsp_url(
    repo_calibration_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret_rtsp = "rtsp://admin:supersecret@192.168.50.99:554/live"
    clock_state = MutableClock(datetime(2026, 12, 12, 8, 0, 0, tzinfo=UTC))
    clock = ServerLoopClock(loop_duration_ms=32800, now_fn=clock_state.now)
    cfg = Settings(
        HUST_POWER_VISION_SECRET=TEST_VISION_SECRET,
        VISION_SOURCE_KIND="AUTHORIZED_CAMERA",
        VISION_RTSP_URL=secret_rtsp,
        VISION_CALIBRATION_PATH=str(repo_calibration_path),
        VISION_DETECTOR_MODE="fake",
        VISION_BACKGROUND_LOOP_ENABLED=False,
    )
    runtime = build_runtime(cfg, detector=FakeDetector(), clock=clock)
    app.state.vision_runtime = runtime

    now_ms = int(clock_state.now().timestamp() * 1000)
    transport = httpx.ASGITransport(app=app)
    try:
        with caplog.at_level(logging.DEBUG):
            await runtime.step_once()
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                r_health = await client.get("/api/v1/vision/health")
                r_status = await client.get("/api/v1/vision/status")
                r_stream = await client.get(
                    "/internal/v1/stream/CAM-D4-201",
                    headers=_signed_headers(TEST_VISION_SECRET, now_ms),
                )

        assert r_health.status_code == 200
        assert r_health.json()["sourceAllowed"] is False
        assert r_status.status_code == 200
        assert r_status.json()["sourceAllowed"] is False
        assert all(d["visionStatus"] == "UNKNOWN" for d in r_status.json()["desks"])
        assert r_stream.status_code == 503

        combined_outputs = (
            r_health.text + r_status.text + r_stream.text + caplog.text + repr(cfg)
        )
        assert secret_rtsp not in combined_outputs
        assert "supersecret" not in combined_outputs
        assert TEST_VISION_SECRET not in combined_outputs
    finally:
        runtime.source.close()
        app.state.vision_runtime = None


def test_publisher_event_seq_defaults_to_epoch_ms_and_supports_override() -> None:
    pub_default = VisionPublisher(
        backend_base_url="http://backend:8080",
        hmac_secret=TEST_VISION_SECRET,
    )
    assert pub_default.event_seq >= 1_700_000_000_000
    first_seq = pub_default.next_event_seq()
    second_seq = pub_default.next_event_seq()
    assert first_seq >= 1_700_000_000_001
    assert second_seq == first_seq + 1

    pub_custom = VisionPublisher(
        backend_base_url="http://backend:8080",
        hmac_secret=TEST_VISION_SECRET,
        initial_event_seq=42,
    )
    assert pub_custom.event_seq == 42
    assert pub_custom.next_event_seq() == 43

    pub_clamped = VisionPublisher(
        backend_base_url="http://backend:8080",
        hmac_secret=TEST_VISION_SECRET,
        initial_event_seq=-10,
    )
    assert pub_clamped.event_seq == 0
    assert pub_clamped.next_event_seq() == 1
