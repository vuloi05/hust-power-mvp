"""Round 19 tests for ai-service health ping caching, requestedLoanMinutes, and 5-min extend window."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from app.agent.prompts import build_system_prompt
from app.agent.tools import (
    _check_extension_window,
    execute_confirmed_action,
    execute_tool_call,
)
from app.core.db import DatabasePoolManager
from app.services.backend_client import BackendClient


async def test_db_ping_ttl_coalescing_and_no_stale_outage_masking(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    mgr = DatabasePoolManager()

    now = 100.0
    ping_calls = 0
    ping_result: bool | Exception = True

    async def fake_ping_once() -> bool:
        nonlocal ping_calls
        ping_calls += 1
        await asyncio.sleep(0)
        if isinstance(ping_result, Exception):
            raise ping_result
        return ping_result

    monkeypatch.setattr(mgr, "_pool", object())
    monkeypatch.setattr(mgr, "_ping_clock", lambda: now)
    monkeypatch.setattr(mgr, "_ping_once", fake_ping_once)
    mgr.reset_ping_cache()

    try:
        assert await mgr.ping() is True
        assert ping_calls == 1

        now = 104.9
        assert await mgr.ping() is True
        assert ping_calls == 1

        # After 5s TTL expires, 20 concurrent calls coalesce to a single DB probe.
        now = 105.1
        results = await asyncio.gather(*(mgr.ping() for _ in range(20)))
        assert results == [True] * 20
        assert ping_calls == 2

        # Outage after TTL expires must fail immediately and never cache False.
        now = 110.2
        ping_result = RuntimeError("db down")
        assert await mgr.ping() is False
        assert ping_calls == 3

        # Immediate recovery on next check without waiting 5s.
        ping_result = True
        assert await mgr.ping() is True
        assert ping_calls == 4
    finally:
        mgr.reset_ping_cache()


async def test_requested_loan_minutes_validation_and_forwarding(
    student_principal,
    staff_principal,
) -> None:
    captured_requests: list[tuple[str, str, dict[str, Any]]] = []

    current_max_duration = 120

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/v1/lending/policy":
            candidates = (30, 60, 90, 120, 180, 240, 300, 360, 420, 480)
            allowed = [m for m in candidates if m <= current_max_duration]
            return httpx.Response(
                200,
                json={
                    "allowedDurationsMinutes": allowed,
                    "defaultDurationMinutes": 120,
                    "maxLoanDurationMinutes": current_max_duration,
                    "extensionWindowMinutes": 5,
                    "loanReminderMinutes": 5,
                },
            )
        if path == "/api/v1/counters":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 1,
                        "code": "D9-T1",
                        "buildingCode": "D9",
                        "floorNumber": 1,
                        "availableBatteries": 5,
                        "totalBatteries": 10,
                        "availableExtensionCords": 4,
                    }
                ],
            )
        body = json.loads(request.content.decode("utf-8")) if request.content else {}
        captured_requests.append((request.method, path, body))
        if path == "/api/v1/holds":
            return httpx.Response(
                201,
                json={
                    "holdId": 901,
                    "pickupCode": "PL-9001",
                    "counterCode": "D9-T1",
                    "status": "HELD",
                    "requestedLoanMinutes": body.get("requestedLoanMinutes", 120),
                },
            )
        if path == "/api/v1/staff/loans/checkout":
            return httpx.Response(
                201,
                json={
                    "loanId": 701,
                    "counterCode": "D9-T1",
                    "status": "ACTIVE",
                    "requestedLoanMinutes": body.get("requestedLoanMinutes", 120),
                },
            )
        return httpx.Response(404, json={"code": "RESOURCE_NOT_FOUND"})

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://backend:8080")
    bc = BackendClient(http_client=http_client)
    try:
        # Invalid durations (including > default max 120m) rejected before confirmation card
        for bad_val in (0, -30, 45, 180, 270, 500, "abc"):
            bad_outcome = await execute_tool_call(
                tool_name="create_hold_5m",
                args={"counterCode": "D9-T1", "requestedLoanMinutes": bad_val},
                principal=student_principal,
                language="vi",
                student_auto_tools_enabled=True,
                client=bc,
            )
            assert bad_outcome.is_error is True
            assert bad_outcome.output.get("code") == "VALIDATION_ERROR"
            assert bad_outcome.pending_action_spec is None

        # Valid 90m hold at default max 120m creates pendingAction and forwards duration on confirm
        ok_hold_90 = await execute_tool_call(
            tool_name="create_hold_5m",
            args={"counterCode": "D9-T1", "requestedLoanMinutes": 90},
            principal=student_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert ok_hold_90.is_error is False
        assert ok_hold_90.pending_action_spec is not None
        assert ok_hold_90.pending_action_spec["params"]["requestedLoanMinutes"] == 90

        res_hold_90, _, _, _ = await execute_confirmed_action(
            tool_name="create_hold_5m",
            params=ok_hold_90.pending_action_spec["params"],
            principal=student_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert res_hold_90["requestedLoanMinutes"] == 90
        assert captured_requests[-1] == (
            "POST",
            "/api/v1/holds",
            {"counterId": 1, "needExtensionCord": False, "requestedLoanMinutes": 90},
        )

        # When backend policy raises maxLoanDurationMinutes > 120 (e.g. 240), 180m hold is honored
        current_max_duration = 240
        ok_hold = await execute_tool_call(
            tool_name="create_hold_5m",
            args={"counterCode": "D9-T1", "requestedLoanMinutes": 180},
            principal=student_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert ok_hold.is_error is False
        assert ok_hold.pending_action_spec is not None
        assert ok_hold.pending_action_spec["params"]["requestedLoanMinutes"] == 180

        res_hold, _, _, _ = await execute_confirmed_action(
            tool_name="create_hold_5m",
            params=ok_hold.pending_action_spec["params"],
            principal=student_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert res_hold["requestedLoanMinutes"] == 180
        assert captured_requests[-1] == (
            "POST",
            "/api/v1/holds",
            {"counterId": 1, "needExtensionCord": False, "requestedLoanMinutes": 180},
        )

        # Staff checkout validates & forwards requestedLoanMinutes
        bad_staff = await execute_tool_call(
            tool_name="staff_checkout",
            args={"studentCodeOrQr": "20235768", "requestedLoanMinutes": 45},
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert bad_staff.is_error is True
        assert bad_staff.output.get("code") == "VALIDATION_ERROR"

        ok_staff = await execute_tool_call(
            tool_name="staff_checkout",
            args={"studentCodeOrQr": "20235768", "requestedLoanMinutes": 90},
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert ok_staff.is_error is False
        assert ok_staff.pending_action_spec is not None
        res_checkout, _, _, _ = await execute_confirmed_action(
            tool_name="staff_checkout",
            params=ok_staff.pending_action_spec["params"],
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert res_checkout["requestedLoanMinutes"] == 90
        assert captured_requests[-1][2]["requestedLoanMinutes"] == 90
    finally:
        await http_client.aclose()


async def test_extend_loan_respects_five_minute_window_and_prompts(student_principal) -> None:
    now = datetime(2026, 12, 6, 10, 0, 0, tzinfo=UTC)
    assert (
        _check_extension_window(
            (now + timedelta(minutes=5, seconds=1)).isoformat(),
            extension_window_minutes=5,
            now=now,
        )
        is not None
    )
    assert (
        _check_extension_window(
            (now + timedelta(minutes=5)).isoformat(),
            extension_window_minutes=5,
            now=now,
        )
        is None
    )

    class WindowBackendClient(BackendClient):
        def __init__(self, due_at_iso: str) -> None:
            super().__init__()
            self.due_at_iso = due_at_iso

        async def get_lending_policy(self, language: str = "vi") -> dict[str, Any]:
            return {"maxLoanDurationMinutes": 120, "extensionWindowMinutes": 5}

        async def get_my_lending_status(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
            return {"activeHold": None, "activeLoan": {"loanId": 88, "dueAt": self.due_at_iso}}

    too_early_bc = WindowBackendClient((datetime.now(UTC) + timedelta(minutes=25)).isoformat())
    early_outcome = await execute_tool_call(
        tool_name="extend_loan",
        args={"extendMinutes": 30},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=too_early_bc,
    )
    assert early_outcome.is_error is True
    assert early_outcome.output.get("code") == "EXTENSION_WINDOW_NOT_OPEN"
    assert early_outcome.pending_action_spec is None

    in_window_bc = WindowBackendClient((datetime.now(UTC) + timedelta(minutes=4)).isoformat())
    ok_outcome = await execute_tool_call(
        tool_name="extend_loan",
        args={"extendMinutes": 30},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=in_window_bc,
    )
    assert ok_outcome.is_error is False
    assert ok_outcome.pending_action_spec is not None
    assert ok_outcome.pending_action_spec["tool"] == "extend_loan"

    prompt_text = build_system_prompt(
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
    )
    assert "30/60/90/120 minutes, default 120m" in prompt_text
    assert "final 5 minutes" in prompt_text
