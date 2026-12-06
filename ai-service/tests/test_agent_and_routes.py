"""End-to-end route & autonomous agent workflow tests over FastAPI ASGI transport."""

import json
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import httpx

from app.agent.orchestrator import AiOrchestrator
from app.agent.tools import (
    STUDENT_MUTATION_TOOLS,
    execute_confirmed_action,
    execute_tool_call,
    resolve_scoped_tools,
)
from app.core.errors import ApiProblemError
from app.core.llm_router import LlmRouter
from app.core.security import ANONYMOUS_PRINCIPAL, AiPrincipal
from app.main import app
from app.routers import admin as admin_router
from app.routers import chat as chat_router
from app.routers import health as health_router
from app.services.config_service import AiConfigUpdateRequest, AiConfigView
from app.services.conversation_service import (
    ConversationService,
    build_pending_action_record,
    resolve_conversation_uuid,
)
from app.services.usage_service import get_usage_analytics, record_usage_log
from app.state import runtime_state


class StubConversationService:
    def __init__(self) -> None:
        self.messages: list[dict[str, Any]] = []
        self.claimed_calls: int = 0

    async def ensure_conversation(self, *, conversation_id, principal, language, first_message) -> str:
        return conversation_id or "22222222-2222-2222-2222-222222222222"

    async def load_recent_llm_messages(self, conversation_id: str, limit: int = 10) -> list[dict[str, str]]:
        return []

    async def append_message(self, **kwargs) -> int:
        self.messages.append(kwargs)
        return len(self.messages)

    async def get_history(self, *, principal, conversation_id, lang) -> dict[str, Any]:
        return {
            "conversations": [{"conversationId": "22222222-2222-2222-2222-222222222222", "title": "Test"}],
            "conversation": None,
            "messages": [],
        }

    async def claim_pending_action(self, *, action_id, principal, conversation_id, lang, allowed_tools):
        self.claimed_calls += 1
        return (
            1,
            "22222222-2222-2222-2222-222222222222",
            {
                "actionId": action_id,
                "tool": "cancel_hold",
                "params": {"holdId": 77},
                "status": "EXECUTING",
            },
        )

    async def finalize_pending_action(self, *, message_id: int, final_status: str) -> None:
        return None


class StubConfigService:
    def __init__(self, cfg: AiConfigView | None = None) -> None:
        self.cfg = cfg or AiConfigView()
        self.invalidated = False

    async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
        return self.cfg

    async def update_config(self, patch: AiConfigUpdateRequest, *, updated_by: str) -> AiConfigView:
        updates = patch.model_dump(exclude_unset=True)
        merged = self.cfg.model_dump()
        merged.update(updates)
        merged["updated_by"] = updated_by
        self.cfg = AiConfigView.model_validate(merged)
        self.invalidated = True
        return self.cfg


class StubBackendClient:
    async def check_health(self) -> bool:
        return True

    async def get_current_shift(self, language: str = "vi") -> dict[str, Any]:
        return {"currentShift": {"code": "CA_2", "startTime": "09:20", "endTime": "11:50"}}

    async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
        return [
            {
                "id": 1,
                "code": "D9-T1",
                "buildingCode": "D9",
                "floorNumber": 1,
                "availableBatteries": 6,
                "totalBatteries": 10,
                "availableExtensionCords": 4,
            }
        ]

    async def create_hold(
        self,
        raw_token: str,
        *,
        counter_id: int,
        need_extension_cord: bool,
        laptop_battery_percent,
        language: str,
    ) -> dict[str, Any]:
        return {
            "holdId": 501,
            "pickupCode": "PL-8899",
            "counterCode": "D9-T1",
            "status": "HELD",
        }

    async def cancel_hold(self, raw_token: str, *, hold_id: int, language: str) -> dict[str, Any]:
        return {"holdId": hold_id, "status": "CANCELLED"}

    async def get_room_map(self, room_code: str, *, shift_code=None, language: str = "vi") -> dict[str, Any]:
        return {
            "room": {"code": room_code, "buildingCode": room_code.split("-")[0]},
            "desks": [{"id": 12, "deskCode": "A1", "status": "AVAILABLE", "hasOutlet": True, "freePorts": 2}],
        }

    async def search_rooms(self, **_kwargs: Any) -> dict[str, Any]:
        return {"rooms": [{"code": "D9-306", "buildingCode": "D9"}]}

    async def get_my_lending_status(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
        return {"activeHold": {"holdId": 77, "pickupCode": "PL-7777"}, "activeLoan": {"loanId": 88}}

    async def get_my_active_desk(self, raw_token: str, language: str = "vi") -> dict[str, Any] | None:
        return {"deskId": 12, "sessionId": 34, "roomCode": "D9-306", "deskCode": "A1"}

    async def list_staff_loans(
        self,
        raw_token: str,
        *,
        counter_id=None,
        status=None,
        student_code=None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        return []

    async def lookup_staff_loans_narrow(
        self,
        raw_token: str,
        *,
        student_code: str | None = None,
        loan_qr: str | None = None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        return []

    async def list_staff_holds(
        self,
        raw_token: str,
        *,
        counter_id=None,
        student_code=None,
        status: str | None = "HELD",
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        return []

    async def lookup_active_holds_for_staff(
        self,
        student_code: str,
        *,
        raw_token: str = "",
        counter_id=None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        return await self.list_staff_holds(
            raw_token,
            counter_id=counter_id,
            student_code=student_code,
            status="HELD",
            language=language,
        )


async def test_health_and_admin_rbac_and_config_validation(
    monkeypatch,
    student_principal,
    admin_principal,
) -> None:
    monkeypatch.setattr(health_router.db_manager, "ping", lambda: _async_val(True))
    stub_cfg = StubConfigService()
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    empty_usage = {
        "range": "24h",
        "summary": {},
        "timeSeries": [],
        "byProviderModel": [],
        "byRole": [],
        "recentLogs": [],
    }
    monkeypatch.setattr(
        admin_router,
        "get_usage_analytics",
        lambda r: _async_val({**empty_usage, "range": r}),
    )

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Health
            r_health = await client.get("/api/v1/ai/health")
            assert r_health.status_code == 200
            assert r_health.json()["service"] == "ai-service"

            # Student forbidden on admin endpoint
            app.dependency_overrides[admin_router.require_admin] = lambda: _raise_forbidden()
            r_forb = await client.get("/api/v1/ai/admin/config")
            assert r_forb.status_code == 403

            # Admin allowed + invalid temperature rejected with 400 ProblemDetail
            app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal
            r_bad = await client.put("/api/v1/ai/admin/config", json={"temperature": 2.5})
            assert r_bad.status_code == 400
            assert r_bad.headers["content-type"].startswith("application/problem+json")

            r_ok = await client.put(
                "/api/v1/ai/admin/config",
                json={"primaryProvider": "openrouter", "temperature": 0.4},
            )
            assert r_ok.status_code == 200
            assert r_ok.json()["primaryProvider"] == "openrouter"
            assert stub_cfg.invalidated is True

            r_usage = await client.get("/api/v1/ai/admin/usage?range=7d")
            assert r_usage.status_code == 200
            assert r_usage.json()["range"] == "7d"
    finally:
        app.dependency_overrides.clear()


async def test_autonomous_student_bot_auto_hold_and_sse_stream(monkeypatch, student_principal) -> None:
    llm_turn = 0

    def llm_handler(request: httpx.Request) -> httpx.Response:
        nonlocal llm_turn
        payload = json.loads(request.content.decode("utf-8"))
        llm_turn += 1
        if payload.get("stream"):
            usage_line = (
                'data: {"choices":[],"usage":'
                '{"prompt_tokens":30,"completion_tokens":15,"total_tokens":45}}\n\n'
            )
            sse = (
                'data: {"choices":[{"delta":{"content":"Đã giữ pin 100W tại D9-T1, mã PL-8899."}}]}\n\n'
                f"{usage_line}"
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        if llm_turn == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_1",
                                        "type": "function",
                                        "function": {
                                            "name": "create_hold_5m",
                                            "arguments": json.dumps(
                                                {"counterCode": "D9-T1", "needExtensionCord": True}
                                            ),
                                        },
                                    }
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ],
                    "usage": {"prompt_tokens": 25, "completion_tokens": 10, "total_tokens": 35},
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": "Đã giữ chỗ pin 100W tại quầy D9-T1 (mã PL-8899).",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 30, "completion_tokens": 15, "total_tokens": 45},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    stub_conv = StubConversationService()
    stub_cfg = StubConfigService(AiConfigView(student_auto_tools_enabled=True))
    stub_bc = StubBackendClient()

    orch = AiOrchestrator(llm_router=router, config_svc=stub_cfg, conv_svc=stub_conv, bc=stub_bc)
    runtime_state.set_orchestrator(orch)

    logged_usage: list[dict[str, Any]] = []

    async def fake_record_usage(**kwargs):
        logged_usage.append(kwargs)

    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", fake_record_usage)
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    monkeypatch.setattr(chat_router, "conversation_service", stub_conv)

    app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Non-stream student bot prepares pendingAction (1-tap confirmation via /actions/confirm)
            r_json = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "Giữ giúp mình pin 100W ở quầy D9-T1 kèm dây nối dài",
                    "language": "vi",
                    "stream": False,
                },
            )
            assert r_json.status_code == 200
            data = r_json.json()
            assert data["role"] == "ROLE_STUDENT"
            assert "create_hold_5m" in data["toolsUsed"]
            assert data["stateChanged"] == []
            assert data["links"] == [{"label": "100W Lending", "to": "/lending"}]
            assert data["pendingAction"] is not None
            assert data["pendingAction"]["tool"] == "create_hold_5m"
            assert data["pendingAction"]["requiresConfirm"] is True
            assert logged_usage[-1]["status"] in ("SUCCESS", "FAILOVER")

            # SSE streaming mode emits event: action for 1-tap confirmation
            llm_turn = 0
            r_sse = await client.post(
                "/api/v1/ai/chat",
                json={"message": "Giữ giúp mình pin 100W ở quầy D9-T1", "language": "vi", "stream": True},
            )
            assert r_sse.status_code == 200
            assert r_sse.headers.get("x-accel-buffering") == "no"
            body_text = r_sse.text
            assert "event: meta" in body_text
            assert "event: status" in body_text
            assert "event: delta" in body_text
            assert "event: action" in body_text
            assert "event: done" in body_text

            # Confirm action endpoint for authenticated user
            monkeypatch.setattr("app.agent.tools.backend_client", stub_bc)
            r_conf = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": "33333333-3333-3333-3333-333333333333"},
            )
            assert r_conf.status_code == 200
            assert r_conf.json()["executed"] is True
            assert r_conf.json()["stateChanged"] == ["lending"]

            # Unauthenticated / anonymous callers are rejected with 401 UNAUTHORIZED_STAFF
            stub_cfg.cfg = AiConfigView(guest_chat_enabled=True)
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: ANONYMOUS_PRINCIPAL
            r_guest = await client.post("/api/v1/ai/chat", json={"message": "Hello", "stream": True})
            assert r_guest.status_code == 401
            assert r_guest.headers["content-type"].startswith("application/problem+json")
            assert r_guest.json()["code"] == "UNAUTHORIZED_STAFF"

            r_hist = await client.get("/api/v1/ai/history")
            assert r_hist.status_code == 401
    finally:
        app.dependency_overrides.clear()


async def _async_val(v: Any) -> Any:
    return v


def _raise_forbidden():
    from app.core.errors import ApiProblemError

    raise ApiProblemError(403, "FORBIDDEN_STUDENT_SCOPE", "Forbidden", "Admin only")


async def test_router_status_and_health_reflect_updated_ai_config(
    monkeypatch,
    admin_principal,
) -> None:
    router = LlmRouter(groq_keys=["gsk_test_1234567890"], openrouter_keys=["sk-or-v1-abcdefghij1234"])
    runtime_state.set_llm_router(router)
    stub_cfg = StubConfigService()
    monkeypatch.setattr(health_router.db_manager, "ping", lambda: _async_val(True))
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_put = await client.put(
                "/api/v1/ai/admin/config",
                json={
                    "groqModel": "llama-3.3-70b-versatile",
                    "groqFallbackModel": "qwen/qwen3-32b",
                    "openrouterModel": "custom/or-main",
                    "openrouterFallbackModel": "custom/or-fb",
                },
            )
            assert r_put.status_code == 200
            put_json = r_put.json()
            assert put_json["groqFallbackModel"] == "qwen/qwen3-32b"
            assert put_json["openrouterFallbackModel"] == "custom/or-fb"
            assert "groqModelFallback" not in put_json
            assert "openrouterModelFallback" not in put_json

            r_status = await client.get("/api/v1/ai/admin/router-status")
            assert r_status.status_code == 200
            rs_json = r_status.json()
            assert rs_json["primaryProvider"] == "groq"
            assert rs_json["providers"]["groq"]["model"] == "llama-3.3-70b-versatile"
            assert rs_json["providers"]["groq"]["configuredKeys"] == 1
            assert rs_json["providers"]["groq"]["healthyKeys"] == 1
            assert rs_json["providers"]["groq_fallback"]["model"] == "qwen/qwen3-32b"
            assert rs_json["providers"]["openrouter"]["model"] == "custom/or-main"
            assert rs_json["providers"]["openrouter_fallback"]["model"] == "custom/or-fb"
            assert len(rs_json["keys"]) == 4
            assert all("***" in k["keyMask"] for k in rs_json["keys"])
            assert rs_json["rtkCompression"]["enabled"] is True

            r_health = await client.get("/api/v1/ai/health")
            assert r_health.status_code == 200
            h_json = r_health.json()
            assert set(h_json.keys()) == {"status", "service", "timestamp"}
            assert h_json["status"] == "UP"
            assert h_json["service"] == "ai-service"
    finally:
        app.dependency_overrides.clear()


async def test_staff_and_admin_mutation_validation_rejects_missing_params(
    student_principal,
    staff_principal,
    admin_principal,
) -> None:
    stub_bc = StubBackendClient()

    # Missing required params must return ToolOutcome(is_error=True) without pending_action_spec
    bad_staff_cases = [
        ("staff_checkout", {}),
        ("staff_checkout", {"studentCodeOrQr": "   "}),
        ("staff_return", {}),
        ("staff_return", {"loanId": 0}),
        ("staff_swap", {"loanId": -5}),
        ("staff_restock", {}),
        ("staff_restock", {"addedBatteries": 0, "addedExtensionCords": 0}),
    ]
    for tool_name, args in bad_staff_cases:
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=stub_bc,
        )
        assert outcome.is_error is True, f"Expected error for {tool_name} args={args}"
        assert outcome.pending_action_spec is None
        assert outcome.output.get("code") == "VALIDATION_ERROR"

    bad_admin_cases = [
        ("triage_admin_report", {}),
        ("triage_admin_report", {"reportId": 5}),
        ("triage_admin_report", {"reportId": 5, "status": "INVALID"}),
        ("toggle_admin_building", {}),
        ("toggle_admin_building", {"buildingCode": "D9", "powerLinkEnabled": "true"}),
    ]
    for tool_name, args in bad_admin_cases:
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=admin_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=stub_bc,
        )
        assert outcome.is_error is True, f"Expected error for {tool_name} args={args}"
        assert outcome.pending_action_spec is None
        assert outcome.output.get("code") == "VALIDATION_ERROR"

    # Valid params succeed and build pending_action_spec
    ok_staff = await execute_tool_call(
        tool_name="staff_checkout",
        args={"studentCodeOrQr": "20235768"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=stub_bc,
    )
    assert ok_staff.is_error is False
    assert ok_staff.pending_action_spec is not None
    assert ok_staff.pending_action_spec["params"]["studentCodeOrQr"] == "20235768"

    # Out-of-stock counter (0/10) must reject create_hold_5m without emitting pending_action_spec
    class OutOfStockBackendClient(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {
                    "id": 5,
                    "code": "TQB-T4",
                    "buildingCode": "TQB",
                    "floorNumber": 4,
                    "availableBatteries": 0,
                    "totalBatteries": 10,
                    "availableExtensionCords": 2,
                    "nearestAvailableCounter": {
                        "counterId": 4,
                        "counterCode": "TQB-T3",
                        "buildingCode": "TQB",
                        "floorNumber": 3,
                        "availableBatteries": 7,
                    },
                }
            ]

    oos_outcome = await execute_tool_call(
        tool_name="create_hold_5m",
        args={"counterCode": "TQB-T4"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=OutOfStockBackendClient(),
    )
    assert oos_outcome.is_error is True
    assert oos_outcome.pending_action_spec is None
    assert oos_outcome.output.get("code") == "OUT_OF_STOCK"
    assert oos_outcome.output.get("nearestAvailableCounter", {}).get("counterCode") == "TQB-T3"

    # execute_confirmed_action with missing params must raise ApiProblemError(400), never KeyError
    for tool_name, principal in (
        ("staff_checkout", staff_principal),
        ("staff_return", staff_principal),
        ("staff_swap", staff_principal),
        ("triage_admin_report", admin_principal),
        ("toggle_admin_building", admin_principal),
    ):
        try:
            await execute_confirmed_action(
                tool_name=tool_name,
                params={},
                principal=principal,
                language="en",
                client=stub_bc,
            )
            raise AssertionError(f"Expected ApiProblemError(400) for {tool_name}")
        except ApiProblemError as exc:
            assert exc.status_code == 400
            assert exc.code == "VALIDATION_ERROR"


async def test_non_numeric_ids_and_invalid_types_return_validation_error_without_crash(
    monkeypatch,
    student_principal,
    staff_principal,
) -> None:
    stub_bc = StubBackendClient()

    bad_student_calls = [
        ("create_hold_5m", {"counterId": "abc"}),
        ("create_hold_5m", {"counterCode": "D9-T1", "laptopBatteryPercent": "abc"}),
        ("create_hold_5m", {"counterCode": "D9-T1", "laptopBatteryPercent": 150}),
        ("check_in_desk", {"deskId": "abc"}),
        ("check_in_desk", {"roomCode": "D9-306", "portCount": "abc"}),
        ("check_in_desk", {"deskId": "²"}),
        ("extend_loan", {"loanId": "abc", "extendMinutes": 30}),
        ("extend_loan", {"extendMinutes": "abc"}),
        ("cancel_hold", {"holdId": "abc"}),
        ("leave_desk", {"deskId": "abc"}),
        ("leave_desk", {"sessionId": "abc"}),
        ("report_desk_issue", {"deskId": "abc", "reportedStatus": "MAINTENANCE"}),
        ("search_rooms", {"minFreePorts": "abc"}),
    ]
    for tool_name, args in bad_student_calls:
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=student_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=stub_bc,
        )
        assert outcome.is_error is True, f"Expected error for {tool_name} args={args}"
        assert outcome.pending_action_spec is None
        assert outcome.output.get("code") == "VALIDATION_ERROR"

    bad_staff_id_calls = [
        ("list_counter_loans", {"counterId": "abc"}),
        ("staff_checkout", {"studentCodeOrQr": "20235768", "counterId": "abc"}),
        ("staff_return", {"loanId": "abc", "counterId": 1}),
        ("staff_swap", {"loanId": 1, "counterId": "abc"}),
        ("staff_restock", {"counterId": "abc", "addedBatteries": 2}),
    ]
    for tool_name, args in bad_staff_id_calls:
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=staff_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=stub_bc,
        )
        assert outcome.is_error is True, f"Expected error for {tool_name} args={args}"
        assert outcome.pending_action_spec is None
        assert outcome.output.get("code") == "VALIDATION_ERROR"

    # Full AiOrchestrator.run_chat() must recover gracefully instead of raising ValueError
    turn = 0

    def llm_handler(_request: httpx.Request) -> httpx.Response:
        nonlocal turn
        turn += 1
        if turn == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_bad_1",
                                        "type": "function",
                                        "function": {
                                            "name": "create_hold_5m",
                                            "arguments": json.dumps({"counterId": "abc"}),
                                        },
                                    }
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": "Please provide a valid counter code such as D9-T1.",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    orch = AiOrchestrator(
        llm_router=router,
        config_svc=StubConfigService(),
        conv_svc=StubConversationService(),
        bc=stub_bc,
    )
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    res = await orch.run_chat(
        principal=student_principal,
        message="Hold battery at abc",
        conversation_id=None,
        language="en",
    )
    assert "valid counter code" in res["reply"]
    assert res["toolsUsed"] == ["create_hold_5m"]
    await mock_http.aclose()


async def test_e2e_dto_parity_history_sse_usage_and_validation(
    monkeypatch,
    student_principal,
    admin_principal,
) -> None:
    # 1. Non-UUID conversationId & missing actionId 404 parity
    stored_convs: dict[str, dict[str, Any]] = {}
    stored_msgs: list[dict[str, Any]] = []

    class FakeConvCursor:
        def __init__(self) -> None:
            self._one: Any = None
            self._many: list[Any] = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, params=None) -> None:
            norm = " ".join(sql.split())
            if norm.startswith("SELECT id, username, user_role FROM ai_conversations"):
                row = stored_convs.get(params[0])
                self._one = dict(row) if row else None
            elif norm.startswith("INSERT INTO ai_conversations"):
                if params[0] not in stored_convs:
                    stored_convs[params[0]] = {
                        "id": params[0],
                        "username": params[2],
                        "user_role": params[3],
                        "title": params[4],
                        "language": params[5],
                        "message_count": 0,
                        "created_at": datetime.now(UTC),
                        "updated_at": datetime.now(UTC),
                    }
                self._one = None
            elif norm.startswith("SELECT id, title, user_role"):
                self._many = [v for v in stored_convs.values() if v["username"] == params[0]]
            elif norm.startswith("SELECT id, username, title"):
                row = stored_convs.get(params[0])
                self._one = dict(row) if row else None
            elif norm.startswith("SELECT id, role, content, tools_used"):
                self._many = [m for m in stored_msgs if m["conversation_id"] == params[0]]
            elif norm.startswith("SELECT m.id, m.conversation_id"):
                self._one = None

        async def fetchone(self):
            return self._one

        async def fetchall(self):
            return self._many

    @asynccontextmanager
    async def fake_conv_db():
        yield FakeConvCursor()

    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", fake_conv_db)
    svc = ConversationService()
    ext_conv_id = await svc.ensure_conversation(
        conversation_id="t1f15_stu_999",
        principal=student_principal,
        language="vi",
        first_message="Check rooms",
    )
    assert ext_conv_id == "t1f15_stu_999"
    hist = await svc.get_history(
        principal=student_principal,
        conversation_id="t1f15_stu_999",
        lang="vi",
    )
    assert hist["conversationId"] == "t1f15_stu_999"

    try:
        await svc.claim_pending_action(
            action_id="act_nonexistent_999",
            principal=student_principal,
            conversation_id=None,
            lang="en",
            allowed_tools=frozenset({"create_hold_5m"}),
        )
        raise AssertionError("Expected 404 RESOURCE_NOT_FOUND for unknown actionId")
    except ApiProblemError as exc:
        assert exc.status_code == 404
        assert exc.code == "RESOURCE_NOT_FOUND"

    # 2. Usage analytics DTO parity
    class FakeUsageCursor:
        def __init__(self) -> None:
            self._mode = ""

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, _params=None) -> None:
            if "AS total_requests" in sql:
                self._mode = "summary"
            elif "AS bucket_local" in sql:
                self._mode = "ts"
            elif "GROUP BY provider, model" in sql:
                self._mode = "pm"
            elif "GROUP BY user_role" in sql:
                self._mode = "role"
            else:
                self._mode = "logs"

        async def fetchone(self):
            return {
                "total_requests": 2,
                "success_count": 2,
                "failover_count": 0,
                "rate_limited_count": 0,
                "error_count": 0,
                "total_prompt_tokens": 40,
                "total_completion_tokens": 20,
                "total_tokens": 60,
                "total_rtk_chars_saved": 100,
                "avg_latency_ms": 50,
            }

        async def fetchall(self):
            now = datetime.now(UTC)
            if self._mode == "ts":
                return [
                    {
                        "bucket_local": now,
                        "requests": 2,
                        "prompt_tokens": 40,
                        "completion_tokens": 20,
                        "total_tokens": 60,
                        "rtk_chars_saved": 100,
                        "error_count": 0,
                    }
                ]
            if self._mode == "pm":
                return [
                    {
                        "provider": "groq",
                        "model": "openai/gpt-oss-120b",
                        "requests": 2,
                        "success_count": 2,
                        "failover_count": 0,
                        "error_count": 0,
                        "total_tokens": 60,
                        "avg_latency_ms": 50,
                    }
                ]
            if self._mode == "role":
                return [
                    {
                        "user_role": "ROLE_STUDENT",
                        "requests": 2,
                        "total_tokens": 60,
                        "rate_limited_count": 0,
                    }
                ]
            return [
                {
                    "id": 1,
                    "username": None,
                    "user_role": "ANONYMOUS",
                    "provider": "groq",
                    "model": "openai/gpt-oss-120b",
                    "key_slot": 1,
                    "prompt_tokens": 40,
                    "completion_tokens": 20,
                    "total_tokens": 60,
                    "rtk_chars_saved": 100,
                    "latency_ms": 50,
                    "tool_calls_count": 1,
                    "status": "SUCCESS",
                    "error_code": None,
                    "failover_used": False,
                    "language": "vi",
                    "created_at": now,
                }
            ]

    @asynccontextmanager
    async def fake_usage_db():
        yield FakeUsageCursor()

    monkeypatch.setattr("app.services.usage_service.get_db_dict_cursor", fake_usage_db)
    usage = await get_usage_analytics("24h")
    assert usage["summary"]["promptTokens"] == 40
    assert usage["summary"]["completionTokens"] == 20
    assert usage["timeSeries"][0]["tokens"] == 60
    assert usage["byRole"][0]["role"] == "ROLE_STUDENT"
    assert usage["recentLogs"][0]["role"] == "ANONYMOUS"
    assert usage["recentLogs"][0]["username"] == "anonymous"

    # 3. SSE action event flat AiPendingAction & whitespace/NUL byte 400 validation
    turn = 0

    def sse_llm_handler(request: httpx.Request) -> httpx.Response:
        nonlocal turn
        payload = json.loads(request.content.decode("utf-8"))
        turn += 1
        if payload.get("stream"):
            usage_line = (
                'data: {"choices":[],"usage":'
                '{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\n'
            )
            sse = (
                'data: {"choices":[{"delta":{"content":"Please confirm your hold."}}]}\n\n'
                f"{usage_line}"
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_hold_1",
                                    "type": "function",
                                    "function": {
                                        "name": "create_hold_5m",
                                        "arguments": json.dumps({"counterCode": "D9-T1"}),
                                    },
                                }
                            ],
                        },
                        "finish_reason": "tool_calls",
                    }
                ],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(sse_llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    stub_cfg = StubConfigService(AiConfigView(student_auto_tools_enabled=True))
    orch = AiOrchestrator(
        llm_router=router,
        config_svc=stub_cfg,
        conv_svc=StubConversationService(),
        bc=StubBackendClient(),
    )
    runtime_state.set_orchestrator(orch)
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal
    app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_ws = await client.post("/api/v1/ai/chat", json={"message": "   ", "stream": True})
            assert r_ws.status_code == 400
            assert r_ws.json()["code"] == "VALIDATION_ERROR"

            r_nul = await client.post("/api/v1/ai/chat", json={"message": "Hello\x00world"})
            assert r_nul.status_code == 400
            assert r_nul.json()["code"] == "VALIDATION_ERROR"

            r_cfg_nul = await client.put(
                "/api/v1/ai/admin/config",
                json={"customSystemNotes": "bad\x00note"},
            )
            assert r_cfg_nul.status_code == 400
            assert r_cfg_nul.json()["code"] == "VALIDATION_ERROR"

            r_sse = await client.post(
                "/api/v1/ai/chat",
                json={"message": "Giu pin D9-T1", "language": "vi", "stream": True},
            )
            assert r_sse.status_code == 200
            action_line = next(
                ln for ln in r_sse.text.splitlines() if ln.startswith("data: ") and '"actionId"' in ln
            )
            action_payload = json.loads(action_line[6:])
            assert action_payload["tool"] == "create_hold_5m"
            assert action_payload["requiresConfirm"] is True
            assert "pendingAction" not in action_payload

            done_line = [ln for ln in r_sse.text.splitlines() if ln.startswith("data: ")][-1]
            done_payload = json.loads(done_line[6:])
            assert done_payload["role"] == "ROLE_STUDENT"
    finally:
        app.dependency_overrides.clear()
        await mock_http.aclose()


async def test_student_auto_tools_disabled_blocks_mutations_and_keeps_readonly(
    monkeypatch,
    student_principal,
) -> None:
    scoped_disabled = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Giữ pin 100W ở quầy D9-T1",
        student_auto_tools_enabled=False,
    )
    scoped_names = {t["function"]["name"] for t in scoped_disabled}
    assert not (scoped_names & STUDENT_MUTATION_TOOLS)
    assert "list_counters" in scoped_names

    stub_bc = StubBackendClient()
    for tool_name, args in (
        ("create_hold_5m", {"counterCode": "D9-T1"}),
        ("check_in_desk", {"roomCode": "D9-306", "deskCode": "A1"}),
        ("extend_loan", {"loanId": 88, "extendMinutes": 30}),
        ("cancel_hold", {"holdId": 77}),
        ("leave_desk", {"deskId": 12}),
        ("report_desk_issue", {"deskId": 12, "reportedStatus": "MAINTENANCE"}),
    ):
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=student_principal,
            language="vi",
            student_auto_tools_enabled=False,
            client=stub_bc,
        )
        assert outcome.is_error is True
        assert outcome.output.get("code") == "FORBIDDEN_STUDENT_SCOPE"
        assert outcome.pending_action_spec is None
        assert outcome.state_changed is None

    # Even if LLM attempts a hallucinated mutation call, orchestrator keeps pendingAction=None
    turn = 0

    def llm_handler(_request: httpx.Request) -> httpx.Response:
        nonlocal turn
        turn += 1
        if turn == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_blocked_hold",
                                        "type": "function",
                                        "function": {
                                            "name": "create_hold_5m",
                                            "arguments": json.dumps({"counterCode": "D9-T1"}),
                                        },
                                    }
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18},
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": "Tính năng giữ pin tự động đang tạm tắt bởi quản trị viên.",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 16, "completion_tokens": 10, "total_tokens": 26},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    orch = AiOrchestrator(
        llm_router=router,
        config_svc=StubConfigService(AiConfigView(student_auto_tools_enabled=False)),
        conv_svc=StubConversationService(),
        bc=stub_bc,
    )
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    res = await orch.run_chat(
        principal=student_principal,
        message="Giữ pin 100W ở quầy D9-T1 giúp tôi",
        conversation_id=None,
        language="vi",
    )
    assert res["pendingAction"] is None
    assert res["stateChanged"] == []
    await mock_http.aclose()


async def test_usage_log_maps_non_uuid_conversation_id_to_deterministic_uuidv5(
    monkeypatch,
    student_principal,
) -> None:
    inserted_params: list[tuple[Any, ...]] = []

    class FakeInsertCursor:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, params=None) -> None:
            if "INSERT INTO ai_usage_logs" in sql and params is not None:
                inserted_params.append(params)

    @asynccontextmanager
    async def fake_usage_db():
        yield FakeInsertCursor()

    monkeypatch.setattr("app.services.usage_service.get_db_dict_cursor", fake_usage_db)
    external_id = "t1f15_stu_123"
    expected_uuid = resolve_conversation_uuid(external_id)
    assert uuid.UUID(expected_uuid).version == 5
    assert ConversationService._resolve_conversation_ids(external_id, "vi")[1] == expected_uuid

    await record_usage_log(
        conversation_id=external_id,
        user_id=student_principal.user_id,
        username=student_principal.username,
        user_role=student_principal.role,
        provider="groq",
        model="openai/gpt-oss-120b",
        key_slot=1,
        prompt_tokens=10,
        completion_tokens=5,
        total_tokens=15,
        rtk_chars_saved=0,
        latency_ms=42,
        tool_calls_count=0,
        status="SUCCESS",
        language="vi",
    )
    assert len(inserted_params) == 1
    assert inserted_params[0][0] == expected_uuid
    assert str(uuid.UUID(inserted_params[0][0])) == expected_uuid


async def test_unknown_route_and_method_not_allowed_return_rfc9457_problem_detail() -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        r_404 = await client.get("/api/v1/ai/nonexistent-endpoint")
        assert r_404.status_code == 404
        assert r_404.headers["content-type"].startswith("application/problem+json")
        body_404 = r_404.json()
        assert body_404["status"] == 404
        assert body_404["code"] == "RESOURCE_NOT_FOUND"
        assert body_404["instance"] == "/api/v1/ai/nonexistent-endpoint"
        assert body_404["type"] == "https://hustpower.id.vn/problems/resource-not-found"
        assert body_404["title"]
        assert body_404["detail"]
        assert body_404["timestamp"]

        r_405 = await client.delete("/api/v1/ai/health")
        assert r_405.status_code == 405
        assert r_405.headers["content-type"].startswith("application/problem+json")
        body_405 = r_405.json()
        assert body_405["status"] == 405
        assert body_405["code"] == "METHOD_NOT_ALLOWED"
        assert body_405["instance"] == "/api/v1/ai/health"


async def test_orchestrator_guards_malformed_tool_calls_and_invalid_usage_range(
    monkeypatch,
    student_principal,
    admin_principal,
) -> None:
    stub_bc = StubBackendClient()

    for bad_range in ("abc", True, [1, 2], ""):
        outcome = await execute_tool_call(
            tool_name="get_ai_usage_summary",
            args={"range": bad_range},
            principal=admin_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=stub_bc,
        )
        assert outcome.is_error is True
        assert outcome.output.get("code") == "VALIDATION_ERROR"

    turn = 0

    def malformed_llm_handler(request: httpx.Request) -> httpx.Response:
        nonlocal turn
        turn += 1
        payload = json.loads(request.content.decode("utf-8"))
        if payload.get("stream"):
            usage_line = (
                'data: {"choices":[],"usage":'
                '{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}\n\n'
            )
            sse = (
                'data: {"choices":[{"delta":{"content":"Recovered safely from malformed tool calls."}}]}\n\n'
                f"{usage_line}"
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        if turn == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {"id": "c1", "type": "function", "function": "not_a_dict"},
                                    {
                                        "id": "c2",
                                        "type": "function",
                                        "function": {"name": "get_current_shift", "arguments": [1, 2]},
                                    },
                                    {
                                        "id": "c3",
                                        "type": "function",
                                        "function": {"name": "get_current_shift", "arguments": 123},
                                    },
                                    {
                                        "id": "c4",
                                        "type": "function",
                                        "function": {"name": "get_current_shift", "arguments": True},
                                    },
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ],
                    "usage": {"prompt_tokens": 15, "completion_tokens": 8, "total_tokens": 23},
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": "Recovered safely from malformed tool calls.",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 20, "completion_tokens": 8, "total_tokens": 28},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(malformed_llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    orch = AiOrchestrator(
        llm_router=router,
        config_svc=StubConfigService(),
        conv_svc=StubConversationService(),
        bc=stub_bc,
    )
    recorded_conv_ids: list[str | None] = []

    async def capture_usage(**kwargs):
        recorded_conv_ids.append(kwargs.get("conversation_id"))

    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", capture_usage)

    res = await orch.run_chat(
        principal=student_principal,
        message="Check shift",
        conversation_id="t1f15_stu_malformed",
        language="en",
    )
    assert "Recovered safely" in res["reply"]
    assert recorded_conv_ids[-1] == resolve_conversation_uuid("t1f15_stu_malformed")

    turn = 0
    sse_chunks = [
        chunk
        async for chunk in orch.run_chat_stream(
            principal=student_principal,
            message="Check shift",
            conversation_id="t1f15_stu_malformed_sse",
            language="en",
        )
    ]
    sse_text = "".join(sse_chunks)
    assert "event: done" in sse_text
    assert "Recovered safely" in sse_text
    assert recorded_conv_ids[-1] == resolve_conversation_uuid("t1f15_stu_malformed_sse")
    await mock_http.aclose()


async def test_confirm_action_enforces_student_auto_tools_and_must_set_password_before_claim(
    monkeypatch,
    student_principal,
    staff_principal,
    admin_principal,
) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    now = datetime(2026, 12, 3, 8, 0, 0, tzinfo=UTC)
    real_conv_svc = ConversationService(now_fn=lambda: now)

    class SpyBackendClient(StubBackendClient):
        def __init__(self) -> None:
            self.calls: list[str] = []

        async def create_hold(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("create_hold")
            return await super().create_hold(raw_token, **kwargs)

        async def cancel_hold(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("cancel_hold")
            return await super().cancel_hold(raw_token, **kwargs)

        async def check_in_desk(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("check_in_desk")
            return {"deskCode": "A1", "roomCode": "D9-306"}

        async def leave_desk(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("leave_desk")
            return {"status": "LEFT"}

        async def extend_loan(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("extend_loan")
            return {"loanId": kwargs.get("loan_id", 88), "status": "ACTIVE"}

        async def report_desk_issue(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("report_desk_issue")
            return {"reportId": 11, "status": "OPEN"}

        async def staff_checkout(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("staff_checkout")
            return {"loanId": 201, "status": "ACTIVE"}

        async def staff_restock(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("staff_restock")
            return {"counterId": kwargs.get("counter_id", 1), "availableBatteries": 10}

        async def patch_admin_building(self, raw_token: str, **kwargs) -> dict[str, Any]:
            self.calls.append("patch_admin_building")
            return {"buildingCode": kwargs.get("building_code", "D9"), "powerLinkEnabled": True}

    row_state: dict[str, Any] = {}

    class FakeConfirmCursor:
        def __init__(self) -> None:
            self._next: Any = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, params=None) -> None:
            norm = " ".join(sql.split())
            if norm.startswith("SELECT m.id, m.conversation_id"):
                pending = row_state.get("pending_action")
                if pending and pending.get("actionId") == params[-1]:
                    self._next = {
                        "id": row_state["id"],
                        "conversation_id": row_state["conversation_id"],
                        "conv_username": row_state["conv_username"],
                        "pending_action": dict(pending),
                    }
                else:
                    self._next = None
            elif "UPDATE ai_messages m SET pending_action" in norm and "EXECUTING" in norm:
                pending = row_state["pending_action"]
                if pending["status"] == "PENDING":
                    pending["status"] = "EXECUTING"
                    self._next = {"pending_action": dict(pending)}
                else:
                    self._next = None
            elif "UPDATE ai_messages SET pending_action" in norm and "consumedAt" in norm:
                row_state["pending_action"]["status"] = json.loads(params[0])
                row_state["pending_action"]["consumedAt"] = json.loads(params[1])
                self._next = None
            elif norm.startswith("INSERT INTO ai_messages"):
                self._next = {"id": 999}
            else:
                self._next = None

        async def fetchone(self):
            return self._next

    @asynccontextmanager
    async def fake_db():
        yield FakeConfirmCursor()

    spy_bc = SpyBackendClient()
    stub_cfg = StubConfigService(AiConfigView(student_auto_tools_enabled=False))
    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", fake_db)
    monkeypatch.setattr(chat_router, "conversation_service", real_conv_svc)
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    monkeypatch.setattr("app.agent.tools.backend_client", spy_bc)
    monkeypatch.setattr("app.agent.tools.config_service", stub_cfg)

    conv_id = "11111111-1111-1111-1111-111111111111"

    def set_pending(principal: AiPrincipal, tool: str, params: dict[str, Any]) -> dict[str, Any]:
        rec = build_pending_action_record(
            conversation_id=conv_id,
            principal=principal,
            tool=tool,
            params=params,
            summary="Confirm test",
            ttl_seconds=300,
            now=now,
        )
        row_state.clear()
        row_state.update(
            {
                "id": 101,
                "conversation_id": conv_id,
                "conv_username": principal.username,
                "pending_action": rec,
            }
        )
        return rec

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. All 6 student mutation tools must be rejected 403 while preserving PENDING when disabled
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal
            for tool_name, tool_params in (
                ("create_hold_5m", {"counterId": 1, "needExtensionCord": False}),
                ("check_in_desk", {"deskId": 12, "portCount": 1}),
                ("extend_loan", {"loanId": 88, "extendMinutes": 30}),
                ("cancel_hold", {"holdId": 77}),
                ("leave_desk", {"deskId": 12}),
                ("report_desk_issue", {"deskId": 12, "reportedStatus": "MAINTENANCE"}),
            ):
                rec = set_pending(student_principal, tool_name, tool_params)
                r = await client.post("/api/v1/ai/actions/confirm", json={"actionId": rec["actionId"]})
                assert r.status_code == 403, f"Expected 403 for {tool_name}, got {r.status_code}"
                assert r.headers["content-type"].startswith("application/problem+json")
                assert r.json()["code"] == "FORBIDDEN_STUDENT_SCOPE"
                assert row_state["pending_action"]["status"] == "PENDING"
                assert row_state["pending_action"].get("consumedAt") is None
            assert spy_bc.calls == []

            # 2. Re-enabling student_auto_tools_enabled allows confirming the same PENDING hold action
            hold_rec = set_pending(student_principal, "create_hold_5m", {"counterId": 1})
            r_blocked = await client.post(
                "/api/v1/ai/actions/confirm", json={"actionId": hold_rec["actionId"]}
            )
            assert r_blocked.status_code == 403
            assert row_state["pending_action"]["status"] == "PENDING"

            stub_cfg.cfg = AiConfigView(student_auto_tools_enabled=True)
            r_re_enabled = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": hold_rec["actionId"]},
            )
            assert r_re_enabled.status_code == 200
            assert r_re_enabled.json()["executed"] is True
            assert row_state["pending_action"]["status"] == "EXECUTED"
            assert spy_bc.calls == ["create_hold"]

            # 3. must_set_password=True blocks student confirm with 403 BEFORE claiming (keeps PENDING)
            spy_bc.calls.clear()
            locked_student = AiPrincipal(
                user_id=student_principal.user_id,
                username=student_principal.username,
                role="ROLE_STUDENT",
                student_code=student_principal.student_code,
                must_set_password=True,
                raw_token=student_principal.raw_token,
                auth_source="bearer",
            )
            locked_rec = set_pending(locked_student, "create_hold_5m", {"counterId": 1})
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: locked_student
            r_locked = await client.post(
                "/api/v1/ai/actions/confirm", json={"actionId": locked_rec["actionId"]}
            )
            assert r_locked.status_code == 403
            assert r_locked.json()["code"] == "FORBIDDEN_STUDENT_SCOPE"
            assert row_state["pending_action"]["status"] == "PENDING"
            assert row_state["pending_action"].get("consumedAt") is None
            assert spy_bc.calls == []

            # 4. Staff & Admin confirmations remain unaffected when student_auto_tools_enabled=False
            stub_cfg.cfg = AiConfigView(student_auto_tools_enabled=False)
            staff_rec = set_pending(staff_principal, "staff_restock", {"counterId": 1, "addedBatteries": 3})
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: staff_principal
            r_staff_restock = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": staff_rec["actionId"]},
            )
            assert r_staff_restock.status_code == 200
            assert r_staff_restock.json()["executed"] is True
            assert row_state["pending_action"]["status"] == "EXECUTED"

            staff_co_rec = set_pending(
                staff_principal,
                "staff_checkout",
                {"studentCodeOrQr": "20235768", "counterId": 1},
            )
            r_staff_co = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": staff_co_rec["actionId"]},
            )
            assert r_staff_co.status_code == 200
            assert r_staff_co.json()["executed"] is True

            admin_rec = set_pending(
                admin_principal,
                "toggle_admin_building",
                {"buildingCode": "D9", "powerLinkEnabled": True},
            )
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: admin_principal
            r_admin = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": admin_rec["actionId"]},
            )
            assert r_admin.status_code == 200
            assert r_admin.json()["executed"] is True
            assert row_state["pending_action"]["status"] == "EXECUTED"
            assert spy_bc.calls == ["staff_restock", "staff_checkout", "patch_admin_building"]
    finally:
        app.dependency_overrides.clear()


def test_typography_normalization_and_ict_timestamp_annotations() -> None:
    from app.agent.orchestrator import strip_emojis
    from app.agent.tools import _annotate_ict_timestamps

    assert strip_emojis("Tại quầy D9\u2011T1\u202fcòn 5 pin \u26a1") == "Tại quầy D9-T1 còn 5 pin"
    assert strip_emojis("D9\u2013T1 ") == "D9-T1"
    assert strip_emojis("D9\u2011T1 ", strip_whitespace=False) == "D9-T1 "

    annotated = _annotate_ict_timestamps(
        {
            "activeHold": {
                "status": "HELD",
                "expiresAt": "2026-12-03T09:44:00Z",
            },
            "loans": [
                {
                    "status": "ACTIVE",
                    "dueAt": "2026-12-03T11:41:00Z",
                }
            ],
        }
    )
    assert "currentIctTime" in annotated
    assert "2026-12-03 16:44:00" in annotated["activeHold"]["expiresAtIct"]
    assert "2026-12-03 18:41:00" in annotated["loans"][0]["dueAtIct"]


def test_resolve_scoped_tools_folds_vietnamese_diacritics_and_lending_route() -> None:
    from app.agent.tools import resolve_scoped_tools

    leave_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Rời chỗ giúp tôi",
        ui_context={"currentRoute": "/lending"},
        student_auto_tools_enabled=True,
    )
    leave_names = [t["function"]["name"] for t in leave_tools]
    assert "leave_desk" in leave_names

    hold_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Giữ pin ở quầy D9-T1",
        ui_context={"currentRoute": "/map/D9/D9-306", "roomCode": "D9-306"},
        student_auto_tools_enabled=True,
    )
    hold_names = [t["function"]["name"] for t in hold_tools]
    assert "create_hold_5m" in hold_names

    extend_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Gia hạn mượn pin 30 phút",
        ui_context={"currentRoute": "/map/D9/D9-306", "roomCode": "D9-306"},
        student_auto_tools_enabled=True,
    )
    extend_names = [t["function"]["name"] for t in extend_tools]
    assert "extend_loan" in extend_names


def test_react_guardrail_nudges_missing_mutation_tool_once_and_skips_out_of_stock(
    student_principal: AiPrincipal,
) -> None:
    from app.agent.orchestrator import _should_nudge_missing_mutation_tool
    from app.agent.tools import resolve_scoped_tools
    from app.services.config_service import AiConfigView

    cfg = AiConfigView(student_auto_tools_enabled=True)
    hold_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Giu pin o quay D9-T1 giup toi",
        student_auto_tools_enabled=True,
    )
    leave_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Roi cho giup toi",
        student_auto_tools_enabled=True,
    )

    assert _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Giu pin o quay D9-T1 giup toi",
        raw_content="Bạn có cần mượn thêm cáp mở rộng không?",
        scoped_tools=hold_tools,
        tools_used=["list_counters"],
        pending_actions=[],
        already_nudged=False,
    )
    assert _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Giu pin o quay D9-T1 giup toi",
        raw_content="Tôi đã chuẩn bị lệnh giữ pin 5 phút, vui lòng xác nhận trên thẻ.",
        scoped_tools=hold_tools,
        tools_used=["list_counters"],
        pending_actions=[],
        already_nudged=False,
    )
    assert _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Roi cho giup toi",
        raw_content="Chào bạn! Bạn cần hỗ trợ gì cụ thể hôm nay?",
        scoped_tools=leave_tools,
        tools_used=[],
        pending_actions=[],
        already_nudged=False,
    )
    assert not _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Giu pin o quay TQB-T4 giup toi",
        raw_content="Quầy TQB-T4 hiện đã hết pin (0/10). Bạn có thể chuyển sang TQB-T3.",
        scoped_tools=hold_tools,
        tools_used=["list_counters"],
        pending_actions=[],
        already_nudged=False,
    )
    assert not _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Còn bao nhiêu chỗ ở D9?",
        raw_content="D9 hiện có 18 chỗ trống.",
        scoped_tools=hold_tools,
        tools_used=["search_rooms"],
        pending_actions=[],
        already_nudged=False,
    )
    assert not _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Giu pin o quay D9-T1 giup toi",
        raw_content="Bạn có cần mượn thêm cáp mở rộng không?",
        scoped_tools=hold_tools,
        tools_used=["list_counters"],
        pending_actions=[],
        already_nudged=True,
    )


async def test_check_in_desk_rejects_center_no_outlet_without_substituting_outlet_desk(
    student_principal: AiPrincipal,
) -> None:
    from app.agent.tools import execute_tool_call

    class NoOutletRoomClient(StubBackendClient):
        async def get_room_map(self, room_code: str, *, language: str = "vi") -> dict[str, Any]:
            return {
                "room": {"code": room_code, "name": "D9-306"},
                "desks": [
                    {
                        "id": 1,
                        "deskCode": "A1",
                        "zoneType": "WALL_OUTLET",
                        "status": "AVAILABLE",
                        "hasOutlet": True,
                        "freePorts": 2,
                    },
                    {
                        "id": 2,
                        "deskCode": "C1",
                        "zoneType": "CENTER_NO_OUTLET",
                        "status": "AVAILABLE",
                        "hasOutlet": False,
                        "freePorts": 0,
                    },
                ],
            }

    outcome = await execute_tool_call(
        tool_name="check_in_desk",
        args={"roomCode": "D9-306", "deskCode": "CENTER_NO_OUTLET"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=NoOutletRoomClient(),
    )
    assert outcome.is_error is True
    assert outcome.pending_action_spec is None
    assert outcome.output["code"] == "NO_FREE_PORTS"

    missing_outcome = await execute_tool_call(
        tool_name="check_in_desk",
        args={"roomCode": "D9-306", "deskCode": "Z99"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=NoOutletRoomClient(),
    )
    assert missing_outcome.is_error is True
    assert missing_outcome.pending_action_spec is None
    assert missing_outcome.output["code"] == "DESK_NOT_FOUND"


async def test_orchestrator_normalizes_mixed_case_llm_tool_name(
    student_principal: AiPrincipal,
) -> None:
    from app.agent.orchestrator import AiOrchestrator
    from app.services.config_service import AiConfigView

    class StubCfg:
        async def get_config(self) -> AiConfigView:
            return AiConfigView(student_auto_tools_enabled=True)

    class StubConv:
        async def get_history(self, *_args: Any, **_kwargs: Any) -> list[dict[str, str]]:
            return []

        async def append_message(self, *_args: Any, **_kwargs: Any) -> None:
            return None

    class ActiveDeskClient(StubBackendClient):
        async def get_my_active_desk(self, raw_token: str, *, language: str = "vi") -> dict[str, Any]:
            return {"sessionId": 5, "deskId": 1, "deskCode": "A1", "roomCode": "D9-306"}

    class FakeLlm:
        def __init__(self) -> None:
            self.calls = 0

        async def complete(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
            self.calls += 1
            if self.calls == 1:
                return {
                    "choices": [
                        {
                            "message": {
                                "tool_calls": [
                                    {"id": "c1", "function": {"name": "leAVE_desk", "arguments": "{}"}}
                                ]
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    "_9router": {"provider": "groq", "model": "test", "status": "SUCCESS"},
                }
            return {
                "choices": [{"message": {"content": "Đã chuẩn bị thẻ rời chỗ."}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                "_9router": {"provider": "groq", "model": "test", "status": "SUCCESS"},
            }

        @staticmethod
        def strip_thinking_and_cot(text: str) -> str:
            return text

        @staticmethod
        def get_status(*_args: Any, **_kwargs: Any) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=FakeLlm(),  # type: ignore[arg-type]
        config_svc=StubCfg(),  # type: ignore[arg-type]
        conv_svc=StubConv(),  # type: ignore[arg-type]
        bc=ActiveDeskClient(),
    )
    res = await orch._run_react_tools(
        tool_calls=[{"id": "c1", "function": {"name": "leAVE_desk", "arguments": "{}"}}],
        principal=student_principal,
        language="vi",
        config=AiConfigView(student_auto_tools_enabled=True),
        conversation_id="conv-test-case",
        user_message="Roi cho giup toi",
        tools_used=(used := []),
        state_changed=[],
        links=[],
        pending_actions=(pending := []),
        step_index=1,
    )
    assert len(res) == 1
    assert used == ["leave_desk"]
    assert len(pending) == 1
    assert pending[0]["tool"] == "leave_desk"

    # Also verify "day noi dai" sets needExtensionCord=True when LLM omits it
    hold_used: list[str] = []
    hold_pending: list[dict[str, Any]] = []
    await orch._run_react_tools(
        tool_calls=[
            {"id": "c2", "function": {"name": "create_hold_5m", "arguments": '{"counterCode":"D9-T1"}'}}
        ],
        principal=student_principal,
        language="vi",
        config=AiConfigView(student_auto_tools_enabled=True),
        conversation_id="conv-test-cord",
        user_message="Giu pin 100W va day noi dai o quay D9-T1 giup toi",
        tools_used=hold_used,
        state_changed=[],
        links=[],
        pending_actions=hold_pending,
        step_index=1,
    )
    assert hold_used == ["create_hold_5m"]
    assert len(hold_pending) == 1
    assert hold_pending[0]["params"]["needExtensionCord"] is True


async def test_extension_cord_negation_and_co_day_disambiguation(
    student_principal: AiPrincipal,
) -> None:
    from app.agent.orchestrator import AiOrchestrator
    from app.services.config_service import AiConfigView

    class FakeLlm:
        @staticmethod
        def strip_thinking_and_cot(text: str) -> str:
            return text

        @staticmethod
        def get_status(*_args: Any, **_kwargs: Any) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=FakeLlm(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=StubBackendClient(),
    )

    cases: list[tuple[str, bool, bool]] = [
        ("Giữ pin ở D9-T1, không cần dây nối dài", False, False),
        ("Giữ pin ở D9-T1, không lấy dây nối", False, True),
        ("Hold a 100W battery at counter D9-T1, no extension cord please", False, True),
        ("Hold 100W battery at D9-T1 without an extension cord", False, True),
        ("Hold 100W battery at D9-T1, don't need extension cord", False, True),
        ("Hold 100W battery at D9-T1, skip extension cable", False, True),
        ("Giữ pin ở D9-T1, không cần cáp mở rộng", False, True),
        ("Quầy D9-T1 có đầy pin không, giữ pin giúp tôi", False, False),
        ("Giữ pin ở D9-T1 kèm dây nối dài", True, False),
        ("Giữ pin ở D9-T1 có dây nối", True, False),
    ]

    for user_msg, expected_cord, llm_passes_true in cases:
        raw_args = {"counterCode": "D9-T1"}
        if llm_passes_true:
            raw_args["needExtensionCord"] = True
        pending: list[dict[str, Any]] = []
        await orch._run_react_tools(
            tool_calls=[
                {
                    "id": "c_cord",
                    "function": {"name": "create_hold_5m", "arguments": json.dumps(raw_args)},
                }
            ],
            principal=student_principal,
            language="vi",
            config=AiConfigView(student_auto_tools_enabled=True),
            conversation_id="conv-cord-neg",
            user_message=user_msg,
            tools_used=[],
            state_changed=[],
            links=[],
            pending_actions=pending,
            step_index=1,
        )
        assert len(pending) == 1, f"Expected pendingAction for {user_msg!r}"
        assert pending[0]["params"]["needExtensionCord"] is expected_cord, (
            f"Mismatch for {user_msg!r}: got {pending[0]['params']['needExtensionCord']}"
        )


async def test_room_and_building_code_traversal_rejected_and_url_encoded(
    student_principal: AiPrincipal,
    admin_principal: AiPrincipal,
) -> None:
    from app.services.backend_client import BackendApiError, BackendClient

    class FailIfCalledClient(StubBackendClient):
        def __init__(self) -> None:
            self.called = False

        async def get_room_map(self, room_code: str, **kwargs: Any) -> dict[str, Any]:
            self.called = True
            return await super().get_room_map(room_code, **kwargs)

        async def search_rooms(self, **kwargs: Any) -> dict[str, Any]:
            self.called = True
            return await super().search_rooms(**kwargs)

        async def list_counters(self, **kwargs: Any) -> list[dict[str, Any]]:
            self.called = True
            return await super().list_counters(**kwargs)

    spy_client = FailIfCalledClient()
    traversal_payloads = [
        "../counters?",
        "../../admin/overview",
        "D9-306?x=1",
        "D9-306#frag",
        "D9/306",
        "D9\\306",
        "..",
        ".",
        "../admin/users?a=1#b",
    ]

    for payload in traversal_payloads:
        for tool_name, args, caller in (
            ("get_room_map", {"roomCode": payload}, student_principal),
            ("check_in_desk", {"roomCode": payload, "deskCode": "A1"}, student_principal),
            ("search_rooms", {"buildingCode": payload}, student_principal),
            ("list_counters", {"buildingCode": payload}, student_principal),
            ("create_hold_5m", {"buildingCode": payload}, student_principal),
            (
                "toggle_admin_building",
                {"buildingCode": payload, "powerLinkEnabled": False},
                admin_principal,
            ),
        ):
            outcome = await execute_tool_call(
                tool_name=tool_name,
                args=args,
                principal=caller,
                language="en",
                student_auto_tools_enabled=True,
                client=spy_client,
            )
            assert outcome.is_error is True, f"Expected error for {tool_name}({payload!r})"
            assert outcome.pending_action_spec is None
            assert outcome.output.get("code") == "VALIDATION_ERROR"

    assert spy_client.called is False

    seen_paths: list[str] = []

    def transport_handler(request: httpx.Request) -> httpx.Response:
        seen_paths.append(request.url.raw_path.decode("ascii"))
        return httpx.Response(200, json={"room": {"code": "D9-306"}, "desks": []})

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(transport_handler))
    bc = BackendClient(http_client=http_client)
    try:
        for payload in traversal_payloads:
            try:
                await bc.get_room_map(payload)
                raise AssertionError(f"Expected BackendApiError for roomCode={payload!r}")
            except BackendApiError as exc:
                assert exc.status_code == 400
                assert exc.code == "VALIDATION_ERROR"

            try:
                await bc.patch_admin_building("tok", building_code=payload, power_link_enabled=True)
                raise AssertionError(f"Expected BackendApiError for buildingCode={payload!r}")
            except BackendApiError as exc:
                assert exc.status_code == 400
                assert exc.code == "VALIDATION_ERROR"

        await bc.get_room_map("D9-306")
        assert seen_paths[-1] == "/api/v1/rooms/D9-306/map"
    finally:
        await http_client.aclose()


async def test_check_in_desk_by_desk_id_without_room_code_enforces_outlet_and_not_found(
    student_principal: AiPrincipal,
) -> None:
    class MultiDeskClient(StubBackendClient):
        def __init__(self) -> None:
            self.map_calls: list[str] = []

        async def search_rooms(self, **_kwargs: Any) -> dict[str, Any]:
            return {"rooms": [{"code": "D9-306", "buildingCode": "D9"}]}

        async def get_room_map(
            self, room_code: str, *, shift_code=None, language: str = "vi"
        ) -> dict[str, Any]:
            self.map_calls.append(room_code)
            return {
                "room": {"code": room_code, "buildingCode": "D9"},
                "desks": [
                    {
                        "id": 1,
                        "deskCode": "W1",
                        "zoneType": "WALL_OUTLET",
                        "status": "AVAILABLE",
                        "hasOutlet": True,
                        "freePorts": 2,
                    },
                    {
                        "id": 2,
                        "deskCode": "C1",
                        "zoneType": "CENTER_NO_OUTLET",
                        "status": "NO_OUTLET",
                        "hasOutlet": False,
                        "freePorts": 0,
                    },
                ],
            }

    client = MultiDeskClient()

    # deskId=2 (CENTER_NO_OUTLET) without roomCode MUST be rejected with NO_FREE_PORTS
    no_outlet_outcome = await execute_tool_call(
        tool_name="check_in_desk",
        args={"deskId": 2},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=client,
    )
    assert no_outlet_outcome.is_error is True
    assert no_outlet_outcome.pending_action_spec is None
    assert no_outlet_outcome.output["code"] == "NO_FREE_PORTS"

    # Unknown deskId=999 without roomCode MUST be rejected with DESK_NOT_FOUND
    missing_outcome = await execute_tool_call(
        tool_name="check_in_desk",
        args={"deskId": 999},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=client,
    )
    assert missing_outcome.is_error is True
    assert missing_outcome.pending_action_spec is None
    assert missing_outcome.output["code"] == "DESK_NOT_FOUND"

    # Valid deskId=1 with ui_context roomCode resolves directly and emits pendingAction with roomCode
    client.map_calls.clear()
    ok_outcome = await execute_tool_call(
        tool_name="check_in_desk",
        args={"deskId": 1},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=client,
        ui_context={"roomCode": "D9-306"},
    )
    assert ok_outcome.is_error is False
    assert ok_outcome.pending_action_spec is not None
    assert ok_outcome.pending_action_spec["params"]["roomCode"] == "D9-306"
    assert ok_outcome.pending_action_spec["params"]["deskCode"] == "W1"
    assert client.map_calls == ["D9-306"]


async def test_search_rooms_relaxes_overly_strict_filters_and_emits_links(
    student_principal: AiPrincipal,
) -> None:
    class StrictRoomClient(StubBackendClient):
        def __init__(self) -> None:
            self.calls: list[dict[str, Any]] = []

        async def search_rooms(self, **kwargs: Any) -> dict[str, Any]:
            self.calls.append(kwargs)
            if (kwargs.get("min_free_ports") or 1) > 4 or kwargs.get("query") == "yen tinh":
                return {"rooms": [], "contextualGuidance": None}
            return {"rooms": [{"code": "TQB-501", "buildingCode": "TQB"}]}

    client = StrictRoomClient()
    outcome = await execute_tool_call(
        tool_name="search_rooms",
        args={"buildingCode": "TQB", "minFreePorts": 5, "query": "yen tinh"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=client,
    )
    assert outcome.is_error is False
    assert outcome.output.get("relaxedFilter") is True
    assert len(outcome.output.get("rooms") or []) == 1
    assert outcome.links == [{"label": "TQB-501", "to": "/map/TQB/TQB-501"}]
    assert len(client.calls) == 2


async def test_nudge_after_read_tools_and_explicit_counter_fidelity(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    from app.agent.orchestrator import _should_nudge_missing_mutation_tool

    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    cfg = AiConfigView(student_auto_tools_enabled=True)
    checkin_tools = resolve_scoped_tools(
        role="ROLE_STUDENT",
        query="Check-in bat ky ban nao con o cam trong tai D9-306 giup toi",
        student_auto_tools_enabled=True,
    )
    assert _should_nudge_missing_mutation_tool(
        principal=student_principal,
        config=cfg,
        message="Check-in bat ky ban nao con o cam trong tai D9-306 giup toi",
        raw_content="Phòng D9-306 hiện có 6 bàn trống. Tôi chọn bàn A1 gần tường.",
        scoped_tools=checkin_tools,
        tools_used=["search_rooms", "get_room_map", "get_my_active_desk"],
        pending_actions=[],
        already_nudged=False,
    )

    class TwoCounterClient(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {
                    "id": 1,
                    "code": "D9-T1",
                    "buildingCode": "D9",
                    "floorNumber": 1,
                    "availableBatteries": 6,
                    "totalBatteries": 10,
                    "availableExtensionCords": 5,
                },
                {
                    "id": 3,
                    "code": "TQB-T3",
                    "buildingCode": "TQB",
                    "floorNumber": 3,
                    "availableBatteries": 7,
                    "totalBatteries": 10,
                    "availableExtensionCords": 5,
                },
            ]

    class HallucinatingCounterRouter:
        def __init__(self) -> None:
            self.rtk = LlmRouter(groq_keys=[], openrouter_keys=[]).rtk
            self.step = 0

        async def complete(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
            self.step += 1
            if self.step == 1:
                return {
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_wrong_counter",
                                        "type": "function",
                                        "function": {
                                            "name": "create_hold_5m",
                                            "arguments": json.dumps(
                                                {"counterCode": "TQB-T3", "needExtensionCord": True}
                                            ),
                                        },
                                    }
                                ],
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 8},
                    "_9router": {
                        "provider": "groq",
                        "model": "stub",
                        "status": "SUCCESS",
                        "failover_used": False,
                    },
                }
            return {
                "choices": [{"message": {"role": "assistant", "content": "Đã giữ chỗ tại quầy D9-T1."}}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 8},
                "_9router": {
                    "provider": "groq",
                    "model": "stub",
                    "status": "SUCCESS",
                    "failover_used": False,
                },
            }

        def strip_thinking_and_cot(self, text: str) -> str:
            return text

        def get_status(self) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=HallucinatingCounterRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=TwoCounterClient(),  # type: ignore[arg-type]
    )
    res = await orch.run_chat(
        principal=student_principal,
        message="Giu pin 100W va day noi dai o quay D9-T1 giup toi",
        conversation_id=None,
        language="vi",
    )
    assert res["pendingAction"] is not None
    assert res["pendingAction"]["params"]["counterCode"] == "D9-T1"
    assert res["pendingAction"]["params"]["needExtensionCord"] is True


async def test_orchestrator_turn_budget_pending_fast_fallback_and_read_dedup(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    # 1. Read-tool deduplication + immediate force_synthesis after pendingAction
    #    plus fast confirmation fallback when synthesis returns None under tight budget.
    seen_tool_choices: list[str] = []
    backend_list_calls = 0

    class CountingBackend(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            nonlocal backend_list_calls
            backend_list_calls += 1
            return await super().list_counters(building_code=building_code, language=language)

    class LoopAndTimeoutRouter:
        def __init__(self) -> None:
            self.step = 0

        async def complete(self, _messages: list[dict[str, Any]], **kwargs: Any) -> dict[str, Any] | None:
            self.step += 1
            seen_tool_choices.append(str(kwargs.get("tool_choice")))
            if self.step in (1, 2):
                # LLM calls identical read tool twice
                return {
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": f"c_list_{self.step}",
                                        "type": "function",
                                        "function": {
                                            "name": "list_counters",
                                            "arguments": '{"buildingCode":"D9"}',
                                        },
                                    }
                                ],
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    "_9router": {
                        "provider": "openrouter",
                        "model": "120b",
                        "status": "FAILOVER",
                        "failover_used": True,
                    },
                }
            # On forced synthesis (tool_choice=="none"), simulate timeout returning None -> triggers fallback
            return None

        async def complete_stream(self, *_args: Any, **_kwargs: Any):
            yield {"type": "error", "detail": "timeout"}

        def strip_thinking_and_cot(self, text: str) -> str:
            return text

        def get_status(self) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=LoopAndTimeoutRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=CountingBackend(),  # type: ignore[arg-type]
        turn_budget_s=28.0,
    )
    res_dedup = await orch.run_chat(
        principal=student_principal,
        message="Kiểm tra quầy D9",
        conversation_id=None,
        language="vi",
    )
    assert backend_list_calls == 1
    assert seen_tool_choices == ["auto", "auto", "none"]
    assert res_dedup["toolsUsed"] == ["list_counters"]

    # 2. SSE mode with pendingAction + complete_stream timeout -> emits delta + action + done (NO error)
    class HoldThenStreamFailRouter:
        async def complete(self, _messages: list[dict[str, Any]], **_kwargs: Any) -> dict[str, Any]:
            return {
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "c_hold",
                                    "type": "function",
                                    "function": {
                                        "name": "create_hold_5m",
                                        "arguments": '{"counterCode":"D9-T1"}',
                                    },
                                }
                            ],
                        }
                    }
                ],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                "_9router": {
                    "provider": "openrouter",
                    "model": "120b",
                    "status": "FAILOVER",
                    "failover_used": True,
                },
            }

        async def complete_stream(self, *_args: Any, **_kwargs: Any):
            yield {"type": "error", "detail": "All configured AI providers are currently unavailable."}

        def strip_thinking_and_cot(self, text: str) -> str:
            return text

        def get_status(self) -> dict[str, Any]:
            return {}

    orch_sse = AiOrchestrator(
        llm_router=HoldThenStreamFailRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=StubBackendClient(),  # type: ignore[arg-type]
        turn_budget_s=28.0,
    )
    sse_events = [
        ev
        async for ev in orch_sse.run_chat_stream(
            principal=student_principal,
            message="Giữ pin ở quầy D9-T1 giúp mình",
            conversation_id=None,
            language="vi",
        )
    ]
    joined_sse = "".join(sse_events)
    assert "event: error" not in joined_sse
    assert "event: action" in joined_sse
    assert "event: done" in joined_sse
    assert "Xác nhận" in joined_sse


async def test_orchestrator_tool_outcome_fallback_on_synthesis_429(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    class _NoopRtk:
        def compress(self, raw_json: str, **_kwargs: Any) -> str:
            return raw_json

    class OutOfStockCountersClient(StubBackendClient):
        async def list_counters(
            self, *, building_code: str | None = None, language: str = "vi"
        ) -> list[dict[str, Any]]:
            return [
                {
                    "id": 4,
                    "code": "TQB-T4",
                    "buildingCode": "TQB",
                    "availableBatteries": 0,
                    "nearestAvailableCounter": {"code": "TQB-T3", "availableBatteries": 3},
                },
                {"id": 3, "code": "TQB-T3", "buildingCode": "TQB", "availableBatteries": 3},
                {"id": 1, "code": "D9-T1", "buildingCode": "D9", "availableBatteries": 5},
            ]

    class ToolThenRateLimitRouter:
        def __init__(self) -> None:
            self.step = 0
            self.rtk = _NoopRtk()

        async def complete(self, *_args: Any, **_kwargs: Any) -> dict[str, Any] | None:
            self.step += 1
            if self.step == 1:
                return {
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_counters",
                                        "type": "function",
                                        "function": {
                                            "name": "list_counters",
                                            "arguments": '{"buildingCode":"TQB"}',
                                        },
                                    }
                                ],
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    "_9router": {
                        "provider": "groq",
                        "model": "stub",
                        "status": "SUCCESS",
                        "failover_used": False,
                    },
                }
            return None

        async def complete_stream(self, *_args: Any, **_kwargs: Any):
            yield {"type": "error", "detail": "All configured AI providers are currently unavailable."}

        def strip_thinking_and_cot(self, text: str) -> str:
            return text

        def get_status(self) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=ToolThenRateLimitRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=OutOfStockCountersClient(),  # type: ignore[arg-type]
    )
    res = await orch.run_chat(
        principal=student_principal,
        message="Giu pin o quay TQB-T4 giup toi",
        conversation_id=None,
        language="vi",
    )
    assert res["pendingAction"] is None
    assert "TQB-T4" in res["reply"]
    assert "TQB-T3" in res["reply"]
    assert "gián đoạn" not in res["reply"]

    orch_stream = AiOrchestrator(
        llm_router=ToolThenRateLimitRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=OutOfStockCountersClient(),  # type: ignore[arg-type]
    )
    stream_out = "".join(
        [
            ev
            async for ev in orch_stream.run_chat_stream(
                principal=student_principal,
                message="Giu pin o quay TQB-T4 giup toi",
                conversation_id=None,
                language="vi",
            )
        ]
    )
    assert "event: error" not in stream_out
    assert "event: done" in stream_out
    assert "TQB-T3" in stream_out


async def test_admin_config_supports_orcarouter_provider_and_models(
    monkeypatch,
    admin_principal,
) -> None:
    router = LlmRouter(
        groq_keys=["gsk_test_1234567890"],
        orcarouter_keys=["orca-key-abcdefghij1234"],
        openrouter_keys=["sk-or-v1-abcdefghij1234"],
    )
    runtime_state.set_llm_router(router)
    stub_cfg = StubConfigService()
    monkeypatch.setattr(health_router.db_manager, "ping", lambda: _async_val(True))
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_put = await client.put(
                "/api/v1/ai/admin/config",
                json={
                    "primaryProvider": "orcarouter",
                    "orcarouterModel": "deepseek/deepseek-v4-flash-free",
                    "orcarouterFallbackModel": "tencent/hy4-preview-free",
                },
            )
            assert r_put.status_code == 200
            put_json = r_put.json()
            assert put_json["primaryProvider"] == "orcarouter"
            assert put_json["orcarouterModel"] == "deepseek/deepseek-v4-flash-free"
            assert put_json["orcarouterFallbackModel"] == "tencent/hy4-preview-free"
            assert "orcarouterModelFallback" not in put_json

            r_status = await client.get("/api/v1/ai/admin/router-status")
            assert r_status.status_code == 200
            rs_json = r_status.json()
            assert rs_json["primaryProvider"] == "orcarouter"
            assert rs_json["providers"]["orcarouter"]["model"] == "deepseek/deepseek-v4-flash-free"
            assert rs_json["providers"]["orcarouter_fallback"]["model"] == "tencent/hy4-preview-free"
            assert all("***" in k["keyMask"] for k in rs_json["keys"])

            r_health = await client.get("/api/v1/ai/health")
            assert r_health.status_code == 200
            assert set(r_health.json().keys()) == {"status", "service", "timestamp"}
    finally:
        app.dependency_overrides.clear()


async def test_admin_config_rejects_whitespace_only_and_trims_model_names(
    monkeypatch,
    admin_principal,
) -> None:
    from pydantic import ValidationError

    stub_cfg = StubConfigService()
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal

    model_fields = (
        "groqModel",
        "groqFallbackModel",
        "openrouterModel",
        "openrouterFallbackModel",
        "orcarouterModel",
        "orcarouterFallbackModel",
    )

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            for field_name in model_fields:
                for bad_value in ("   ", "\t\n  ", ""):
                    res = await client.put("/api/v1/ai/admin/config", json={field_name: bad_value})
                    assert res.status_code == 400, (
                        f"Expected 400 for {field_name}={bad_value!r}, got {res.status_code}"
                    )
                    assert res.headers["content-type"].startswith("application/problem+json")
                    body = res.json()
                    assert body["code"] == "VALIDATION_ERROR"
                    assert any(field_name in v.get("field", "") for v in body.get("violations", []))

            # Surrounding whitespace is trimmed and whitespace-only customSystemNotes collapses to None.
            r_trim = await client.put(
                "/api/v1/ai/admin/config",
                json={"groqModel": "  openai/gpt-oss-120b  ", "customSystemNotes": "   "},
            )
            assert r_trim.status_code == 200
            trim_json = r_trim.json()
            assert trim_json["groqModel"] == "openai/gpt-oss-120b"
            assert trim_json["customSystemNotes"] is None
    finally:
        app.dependency_overrides.clear()

    # AiConfigView also rejects blank model strings and strips padding cleanly.
    for attr_name in (
        "groq_model",
        "groq_model_fallback",
        "openrouter_model",
        "openrouter_model_fallback",
        "orcarouter_model",
        "orcarouter_model_fallback",
    ):
        try:
            AiConfigView(**{attr_name: "   "})
            raise AssertionError(f"Expected ValidationError for AiConfigView({attr_name}='   ')")
        except ValidationError:
            pass
        trimmed_view = AiConfigView(**{attr_name: "  custom/model-id  ", "custom_system_notes": "   "})
        assert getattr(trimmed_view, attr_name) == "custom/model-id"
        assert trimmed_view.custom_system_notes is None


async def test_auth_runs_before_validation_and_real_require_admin_rbac(monkeypatch) -> None:
    from tests.conftest import TEST_AUTH_SECRET, TEST_JWT_ISSUER, mint_hs256_jwt

    monkeypatch.setattr("app.core.security.settings.HUST_POWER_AUTH_SECRET", TEST_AUTH_SECRET)
    monkeypatch.setattr("app.core.security.settings.HUST_POWER_JWT_ISSUER", TEST_JWT_ISSUER)

    accounts: dict[str, dict[str, Any]] = {
        "20235768": {
            "id": 10,
            "username": "20235768",
            "role": "ROLE_STUDENT",
            "display_name": "Student",
            "student_code": "20235768",
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 1,
        },
        "staff_d9": {
            "id": 2,
            "username": "staff_d9",
            "role": "ROLE_STAFF",
            "display_name": "Staff D9",
            "student_code": None,
            "counter_code": "D9-T1",
            "enabled": True,
            "must_set_password": False,
            "token_version": 1,
        },
        "admin_hust": {
            "id": 1,
            "username": "admin_hust",
            "role": "ROLE_ADMIN",
            "display_name": "Admin",
            "student_code": None,
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 1,
        },
    }

    async def fake_fetch_user(username: str) -> dict[str, Any] | None:
        return accounts.get(username)

    monkeypatch.setattr("app.core.security.fetch_app_user_by_username", fake_fetch_user)
    stub_cfg = StubConfigService()
    monkeypatch.setattr(admin_router, "config_service", stub_cfg)
    app.dependency_overrides.clear()

    student_jwt = mint_hs256_jwt(sub="20235768", role="ROLE_STUDENT", student_code="20235768", ver=1)
    staff_jwt = mint_hs256_jwt(
        sub="staff_d9", role="ROLE_STAFF", counter_code="D9-T1", student_code=None, ver=1
    )
    admin_jwt = mint_hs256_jwt(sub="admin_hust", role="ROLE_ADMIN", student_code=None, ver=1)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Unauthenticated {} or malformed bodies MUST return 401 BEFORE Pydantic 400 validation
        for bad_body in ({}, {"message": ""}, {"message": "   "}):
            r_chat_unauth = await client.post("/api/v1/ai/chat", json=bad_body)
            assert r_chat_unauth.status_code == 401
            assert r_chat_unauth.json()["code"] == "UNAUTHORIZED_STAFF"

        for bad_confirm in ({}, {"actionToken": "bad"}, {"actionId": ""}):
            r_conf_unauth = await client.post("/api/v1/ai/actions/confirm", json=bad_confirm)
            assert r_conf_unauth.status_code == 401
            assert r_conf_unauth.json()["code"] == "UNAUTHORIZED_STAFF"

        r_hist_unauth = await client.get("/api/v1/ai/history")
        assert r_hist_unauth.status_code == 401
        assert r_hist_unauth.json()["code"] == "UNAUTHORIZED_STAFF"

        # 2. Real require_admin (without overriding require_admin): 401 / 403 / 200
        r_admin_anon = await client.get("/api/v1/ai/admin/config")
        assert r_admin_anon.status_code == 401
        assert r_admin_anon.json()["code"] == "UNAUTHORIZED_STAFF"

        r_admin_stu = await client.get(
            "/api/v1/ai/admin/config",
            headers={"Authorization": f"Bearer {student_jwt}"},
        )
        assert r_admin_stu.status_code == 403
        assert r_admin_stu.json()["code"] == "FORBIDDEN_STUDENT_SCOPE"

        r_admin_staff = await client.get(
            "/api/v1/ai/admin/config",
            headers={"Authorization": f"Bearer {staff_jwt}"},
        )
        assert r_admin_staff.status_code == 403
        assert r_admin_staff.json()["code"] == "FORBIDDEN_STUDENT_SCOPE"

        r_admin_ok = await client.get(
            "/api/v1/ai/admin/config",
            headers={"Authorization": f"Bearer {admin_jwt}"},
        )
        assert r_admin_ok.status_code == 200
        assert r_admin_ok.json()["primaryProvider"] == "groq"


async def test_chat_429_cors_expose_headers_sse_no_gzip_and_health_503(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    stub_cfg = StubConfigService(AiConfigView(rate_limit_rpm_student=1))
    stub_conv = StubConversationService()
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    monkeypatch.setattr(chat_router, "conversation_service", stub_conv)
    monkeypatch.setattr(health_router.db_manager, "ping", lambda: _async_val(False))
    monkeypatch.setattr(chat_router, "record_usage_log", lambda **_kw: _async_val(None))
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    def ok_handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        if payload.get("stream"):
            sse = (
                'data: {"choices":[{"delta":{"content":"Phòng D9-306 còn 4 cổng trống."}}]}\n\n'
                'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":8}}\n\n'
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"role": "assistant", "content": "D9-306 còn 4 cổng."}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(ok_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    orch = AiOrchestrator(
        llm_router=router,
        config_svc=stub_cfg,  # type: ignore[arg-type]
        conv_svc=stub_conv,  # type: ignore[arg-type]
        bc=StubBackendClient(),  # type: ignore[arg-type]
    )
    runtime_state.set_orchestrator(orch)
    app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal

    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Health returns 503 when DB is DOWN (status/service/timestamp only)
            r_health_down = await client.get("/api/v1/ai/health")
            assert r_health_down.status_code == 503
            assert set(r_health_down.json().keys()) == {"status", "service", "timestamp"}
            assert r_health_down.json()["status"] == "DOWN"
            assert r_health_down.json()["service"] == "ai-service"

            # 2. SSE streaming request with Accept-Encoding: gzip must NOT be gzip-compressed
            r_sse = await client.post(
                "/api/v1/ai/chat",
                json={"message": "D9-306?", "stream": True},
                headers={
                    "Accept-Encoding": "gzip",
                    "Origin": "http://localhost:3000",
                },
            )
            assert r_sse.status_code == 200
            assert "content-encoding" not in {k.lower(): v for k, v in r_sse.headers.items()}
            assert "event: done" in r_sse.text

            # 3. Second request exceeds rpm_student=1 -> 429 with CORS expose_headers
            r_429 = await client.post(
                "/api/v1/ai/chat",
                json={"message": "D9-306 again?", "stream": False},
                headers={"Origin": "http://localhost:3000"},
            )
            assert r_429.status_code == 429
            assert r_429.json()["code"] == "RATE_LIMIT_EXCEEDED"
            assert int(r_429.headers["retry-after"]) >= 1
            assert r_429.headers["x-ratelimit-remaining"] == "0"
            exposed = r_429.headers.get("access-control-expose-headers", "")
            assert "Retry-After" in exposed
            assert "X-RateLimit-Remaining" in exposed
    finally:
        app.dependency_overrides.clear()
        await mock_http.aclose()


async def test_confirm_action_cancelled_error_finalizes_failed(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    import asyncio

    from starlette.requests import Request

    finalized: list[tuple[int, str]] = []

    class TrackingConvSvc(StubConversationService):
        async def finalize_pending_action(self, *, message_id: int, final_status: str) -> None:
            finalized.append((message_id, final_status))

    async def cancelled_execute(**_kwargs: Any) -> Any:
        raise asyncio.CancelledError()

    monkeypatch.setattr(chat_router, "conversation_service", TrackingConvSvc())
    monkeypatch.setattr(chat_router, "config_service", StubConfigService())
    monkeypatch.setattr(chat_router, "execute_confirmed_action", cancelled_execute)

    req = Request({"type": "http", "method": "POST", "path": "/api/v1/ai/actions/confirm", "headers": []})
    body = chat_router.ConfirmActionRequest(actionId="44444444-4444-4444-4444-444444444444")
    try:
        await chat_router.confirm_action_endpoint(body=body, request=req, principal=student_principal)
        raise AssertionError("Expected asyncio.CancelledError to propagate")
    except asyncio.CancelledError:
        pass
    assert finalized == [(1, "FAILED")]


async def test_resolve_counter_rejects_invalid_targets_and_staff_counter_binding(
    student_principal: AiPrincipal,
    staff_principal: AiPrincipal,
) -> None:
    class MultiCounterClient(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {
                    "id": 1,
                    "code": "D9-T1",
                    "buildingCode": "D9",
                    "availableBatteries": 5,
                    "availableExtensionCords": 2,
                },
                {
                    "id": 3,
                    "code": "TQB-T3",
                    "buildingCode": "TQB",
                    "availableBatteries": 4,
                    "availableExtensionCords": 2,
                },
                {
                    "id": 4,
                    "code": "TQB-T4",
                    "buildingCode": "TQB",
                    "availableBatteries": 0,
                    "availableExtensionCords": 2,
                },
            ]

    bc = MultiCounterClient()

    # Unknown counterCode / counterId / inactive buildingCode must NOT fall back to D9-T1.
    for bad_args in (
        {"counterCode": "X9-T1"},
        {"counterId": 999},
        {"buildingCode": "C7"},
        {"buildingCode": "TQB"},
    ):
        outcome = await execute_tool_call(
            tool_name="create_hold_5m",
            args=bad_args,
            principal=student_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert outcome.is_error is True
        assert outcome.pending_action_spec is None

    # ROLE_STAFF bound to D9-T1 cannot prepare mutation for TQB-T3.
    staff_cross = await execute_tool_call(
        tool_name="staff_checkout",
        args={"studentCodeOrQr": "20235768", "counterCode": "TQB-T3"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert staff_cross.is_error is True
    assert staff_cross.output["code"] == "FORBIDDEN_TOOL_SCOPE"
    assert staff_cross.pending_action_spec is None

    # execute_confirmed_action validates shiftCode, reportedStatus, and note consistently.
    for bad_tool, bad_params in (
        ("check_in_desk", {"deskId": 12, "shiftCode": "INVALID_SHIFT"}),
        ("report_desk_issue", {"deskId": 12, "reportedStatus": "BROKEN"}),
        ("report_desk_issue", {"deskId": 12, "reportedStatus": "MAINTENANCE", "note": 123}),
    ):
        try:
            await execute_confirmed_action(
                tool_name=bad_tool,
                params=bad_params,
                principal=student_principal,
                language="en",
                student_auto_tools_enabled=True,
                client=bc,
            )
            raise AssertionError(f"Expected 400 VALIDATION_ERROR for {bad_tool} {bad_params}")
        except ApiProblemError as exc:
            assert exc.status_code == 400
            assert exc.code == "VALIDATION_ERROR"


async def test_orchestrator_raw_leak_force_synthesis_stream_guard_and_switch_counter(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", lambda **_kw: _async_val(None))

    class SwitchCounterClient(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {
                    "id": 1,
                    "code": "D9-T1",
                    "buildingCode": "D9",
                    "availableBatteries": 5,
                    "availableExtensionCords": 2,
                },
                {
                    "id": 3,
                    "code": "TQB-T3",
                    "buildingCode": "TQB",
                    "availableBatteries": 4,
                    "availableExtensionCords": 2,
                },
                {
                    "id": 4,
                    "code": "TQB-T4",
                    "buildingCode": "TQB",
                    "availableBatteries": 0,
                    "availableExtensionCords": 2,
                },
                {
                    "id": 9,
                    "code": "B1-T2",
                    "buildingCode": "B1",
                    "availableBatteries": 3,
                    "availableExtensionCords": 1,
                },
            ]

    # 1. force_synthesis=True + raw JSON leak must NOT loop repeatedly
    complete_calls = 0

    class RawLeakRouter:
        def __init__(self) -> None:
            self.rtk = LlmRouter(groq_keys=[], openrouter_keys=[]).rtk
            self.providers: dict[str, Any] = {}

        async def complete(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
            nonlocal complete_calls
            complete_calls += 1
            return {
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": '{"name":"create_hold_5m","arguments":{"counterCode":"D9-T1"}}',
                        }
                    }
                ],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                "_9router": {"provider": "groq", "model": "m", "status": "SUCCESS", "failover_used": False},
            }

        async def complete_stream(self, *_args: Any, **_kwargs: Any):
            yield {"type": "delta", "text": '{"name":"list_counters","arguments":{}}'}
            yield {
                "type": "meta",
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                "_9router": {"provider": "groq", "model": "m", "status": "SUCCESS", "failover_used": False},
            }

        def strip_thinking_and_cot(self, text: str) -> str:
            return text

        def get_status(self) -> dict[str, Any]:
            return {}

    orch = AiOrchestrator(
        llm_router=RawLeakRouter(),  # type: ignore[arg-type]
        config_svc=StubConfigService(AiConfigView(max_tool_steps=3)),  # type: ignore[arg-type]
        conv_svc=StubConversationService(),  # type: ignore[arg-type]
        bc=SwitchCounterClient(),  # type: ignore[arg-type]
    )
    # Tight budget triggers force_synthesis=True on step 0; raw leak must exit immediately after 1 call.
    clock_ticks = iter([100.0, 123.0, 123.5, 124.0])
    orch._clock = lambda: next(clock_ticks, 124.0)
    res_leak = await orch.run_chat(
        principal=student_principal,
        message="Giữ pin D9-T1",
        conversation_id=None,
        language="vi",
    )
    assert complete_calls == 1
    assert '"name"' not in res_leak["reply"]

    # Stream guard suppresses raw JSON tool leak from complete_stream()
    orch._clock = lambda: 100.0
    stream_text = "".join(
        [
            ev
            async for ev in orch.run_chat_stream(
                principal=student_principal,
                message="Kiểm tra quầy",
                conversation_id=None,
                language="vi",
            )
        ]
    )
    assert '"name":"list_counters"' not in stream_text
    assert "event: done" in stream_text

    # 2. Switch-away query ("TQB-T4 hết pin... quầy còn pin gần nhất") keeps LLM's TQB-T3 choice
    pending_switch: list[dict[str, Any]] = []
    await orch._run_react_tools(
        tool_calls=[
            {
                "id": "c_sw",
                "function": {"name": "create_hold_5m", "arguments": '{"counterCode":"TQB-T3"}'},
            }
        ],
        principal=student_principal,
        language="vi",
        config=AiConfigView(student_auto_tools_enabled=True),
        conversation_id="conv-sw",
        user_message="Quầy TQB-T4 hết pin rồi à? Vậy giữ giúp mình ở quầy còn pin gần nhất",
        tools_used=[],
        state_changed=[],
        links=[],
        pending_actions=pending_switch,
        step_index=1,
    )
    assert len(pending_switch) == 1
    assert pending_switch[0]["params"]["counterCode"] == "TQB-T3"

    # 3. Dynamic counter code (B1-T2) not in old hardcoded 5-code list is recognized
    pending_dyn: list[dict[str, Any]] = []
    await orch._run_react_tools(
        tool_calls=[
            {
                "id": "c_dyn",
                "function": {"name": "create_hold_5m", "arguments": '{"counterCode":"TQB-T3"}'},
            }
        ],
        principal=student_principal,
        language="vi",
        config=AiConfigView(student_auto_tools_enabled=True),
        conversation_id="conv-dyn",
        user_message="Giữ pin 100W ở quầy B1-T2 giúp tôi",
        tools_used=[],
        state_changed=[],
        links=[],
        pending_actions=pending_dyn,
        step_index=1,
    )
    assert len(pending_dyn) == 1
    assert pending_dyn[0]["params"]["counterCode"] == "B1-T2"

    # 4. Cap MAX_TOOL_CALLS_PER_STEP=6 and allow at most 1 pendingAction per turn
    pending_multi: list[dict[str, Any]] = []
    used_multi: list[str] = []
    msgs_multi = await orch._run_react_tools(
        tool_calls=[
            {"id": "m1", "function": {"name": "create_hold_5m", "arguments": '{"counterCode":"D9-T1"}'}},
            {"id": "m2", "function": {"name": "cancel_hold", "arguments": '{"holdId":77}'}},
            {"id": "m3", "function": {"name": "get_current_shift", "arguments": "{}"}},
            {"id": "m4", "function": {"name": "search_rooms", "arguments": "{}"}},
            {"id": "m5", "function": {"name": "list_counters", "arguments": "{}"}},
            {"id": "m6", "function": {"name": "get_my_active_desk", "arguments": "{}"}},
            {"id": "m7", "function": {"name": "get_my_lending_status", "arguments": "{}"}},
        ],
        principal=student_principal,
        language="vi",
        config=AiConfigView(student_auto_tools_enabled=True),
        conversation_id="conv-cap",
        user_message="Giữ pin D9-T1",
        tools_used=used_multi,
        state_changed=[],
        links=[],
        pending_actions=pending_multi,
        step_index=1,
    )
    assert len(msgs_multi) == 6
    assert len(pending_multi) == 1
    assert pending_multi[0]["tool"] == "create_hold_5m"
    assert "cancel_hold" not in used_multi
    assert "MULTIPLE_PENDING_ACTIONS" in msgs_multi[1]["content"]


async def test_staff_counter_scoping_and_restock_cap_across_all_staff_tools(
    monkeypatch,
    staff_principal: AiPrincipal,
    admin_principal: AiPrincipal,
) -> None:
    from app.config import settings as app_settings

    class RecordingStaffBackend(StubBackendClient):
        def __init__(self) -> None:
            self.staff_calls: list[tuple[str, dict[str, Any]]] = []
            self.narrow_lookups: list[dict[str, Any]] = []

        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {"id": 1, "code": "D9-T1", "buildingCode": "D9", "availableBatteries": 5},
                {"id": 3, "code": "TQB-T3", "buildingCode": "TQB", "availableBatteries": 4},
            ]

        async def list_staff_loans(
            self,
            raw_token: str,
            *,
            counter_id=None,
            status=None,
            student_code=None,
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            self.staff_calls.append(
                ("list_staff_loans", {"counter_id": counter_id, "student_code": student_code})
            )
            return []

        async def lookup_staff_loans_narrow(
            self,
            raw_token: str,
            *,
            student_code: str | None = None,
            loan_qr: str | None = None,
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            self.narrow_lookups.append({"student_code": student_code, "loan_qr": loan_qr})
            return []

        async def list_staff_holds(
            self,
            raw_token: str,
            *,
            counter_id=None,
            student_code=None,
            status: str | None = "HELD",
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            self.staff_calls.append(
                (
                    "list_staff_holds",
                    {"counter_id": counter_id, "student_code": student_code, "status": status},
                )
            )
            return []

        async def lookup_active_holds_for_staff(
            self,
            student_code: str,
            *,
            raw_token: str = "",
            counter_id=None,
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            return await self.list_staff_holds(
                raw_token,
                counter_id=counter_id,
                student_code=student_code,
                status="HELD",
                language=language,
            )

        async def staff_restock(self, raw_token: str, **kwargs: Any) -> dict[str, Any]:
            self.staff_calls.append(("staff_restock", kwargs))
            return {"counterId": kwargs["counter_id"], "availableBatteries": 10}

    bc = RecordingStaffBackend()

    # 1. Cross-counter counterCode ("TQB-T3") AND counterId (3) rejected across ALL 7 staff tools
    cross_cases: list[tuple[str, dict[str, Any]]] = [
        ("list_counter_loans", {"counterCode": "TQB-T3"}),
        ("list_counter_loans", {"counterId": 3}),
        ("list_counter_holds", {"counterCode": "TQB-T3"}),
        ("list_counter_holds", {"counterId": 3}),
        ("lookup_student_lending", {"studentCode": "20235768", "counterCode": "TQB-T3"}),
        ("lookup_student_lending", {"studentCode": "20235768", "counterId": 3}),
        ("staff_checkout", {"studentCodeOrQr": "20235768", "counterCode": "TQB-T3"}),
        ("staff_checkout", {"studentCodeOrQr": "20235768", "counterId": 3}),
        ("staff_return", {"loanId": 10, "counterCode": "TQB-T3"}),
        ("staff_return", {"loanId": 10, "counterId": 3}),
        ("staff_swap", {"loanId": 10, "counterCode": "TQB-T3"}),
        ("staff_swap", {"loanId": 10, "counterId": 3}),
        ("staff_restock", {"counterCode": "TQB-T3", "addedBatteries": 2}),
        ("staff_restock", {"counterId": 3, "addedBatteries": 2}),
    ]
    for tool_name, args in cross_cases:
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert outcome.is_error is True, f"Expected error for {tool_name} args={args}"
        assert outcome.output.get("code") == "FORBIDDEN_TOOL_SCOPE", f"Bad code for {tool_name}: {outcome}"
        assert outcome.pending_action_spec is None
    assert bc.staff_calls == []

    # 2. ROLE_STAFF without assigned counter_code is rejected on staff tools
    unassigned_staff = AiPrincipal(
        user_id=99,
        username="staff_none",
        role="ROLE_STAFF",
        counter_code=None,
        raw_token="tok",
        auth_source="bearer",
    )
    for tool_name, args in (
        ("list_counter_loans", {}),
        ("list_counter_holds", {}),
        ("lookup_student_lending", {"studentCode": "20235768"}),
        ("staff_checkout", {"studentCodeOrQr": "20235768"}),
    ):
        outcome = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=unassigned_staff,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert outcome.is_error is True
        assert outcome.output.get("code") == "FORBIDDEN_TOOL_SCOPE"
    assert bc.staff_calls == []

    # 3. Omitting counterId/counterCode for ROLE_STAFF defaults strictly to D9-T1 (id=1)
    for tool_name, args in (
        ("list_counter_loans", {}),
        ("list_counter_holds", {}),
        ("lookup_student_lending", {"studentCode": "20235768"}),
    ):
        ok_out = await execute_tool_call(
            tool_name=tool_name,
            args=args,
            principal=staff_principal,
            language="vi",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert ok_out.is_error is False
    assert all(call_args["counter_id"] == 1 for _, call_args in bc.staff_calls)

    # 4. ROLE_ADMIN is unrestricted across staff read tools (counterId=None or counterId=3)
    bc.staff_calls.clear()
    admin_holds = await execute_tool_call(
        tool_name="list_counter_holds",
        args={"counterCode": "TQB-T3"},
        principal=admin_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert admin_holds.is_error is False
    assert bc.staff_calls[-1] == (
        "list_staff_holds",
        {"counter_id": 3, "student_code": None, "status": "HELD"},
    )

    # 5. execute_confirmed_action enforces counterId + counterCode for ROLE_STAFF
    for bad_params in (
        {"counterId": 3, "addedBatteries": 2},
        {"counterId": 1, "counterCode": "TQB-T3", "addedBatteries": 2},
    ):
        try:
            await execute_confirmed_action(
                tool_name="staff_restock",
                params=bad_params,
                principal=staff_principal,
                language="en",
                client=bc,
            )
            raise AssertionError(f"Expected 403 for {bad_params}")
        except ApiProblemError as exc:
            assert exc.status_code == 403
            assert exc.code == "FORBIDDEN_COUNTER_SCOPE"

    # 6. staff_restock respects HUST_POWER_MAX_RESTOCK_DELTA (default 50, configurable)
    over_default = await execute_tool_call(
        tool_name="staff_restock",
        args={"addedBatteries": 51},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert over_default.is_error is True
    assert over_default.output.get("code") == "VALIDATION_ERROR"

    at_default = await execute_tool_call(
        tool_name="staff_restock",
        args={"addedBatteries": 50},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert at_default.is_error is False
    assert at_default.pending_action_spec is not None

    monkeypatch.setattr(app_settings, "HUST_POWER_MAX_RESTOCK_DELTA", 10)
    over_custom = await execute_tool_call(
        tool_name="staff_restock",
        args={"addedExtensionCords": 11},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert over_custom.is_error is True
    assert over_custom.output.get("code") == "VALIDATION_ERROR"


async def test_list_counter_holds_and_lookup_active_holds_call_backend_http_not_sql(
    monkeypatch,
    staff_principal: AiPrincipal,
) -> None:
    from app.agent.tools import ROLE_TOOL_ALLOWLIST, STAFF_READ_TOOLS
    from app.services.backend_client import BackendClient

    assert "list_counter_holds" in STAFF_READ_TOOLS
    assert "list_counter_holds" in ROLE_TOOL_ALLOWLIST["ROLE_STAFF"]
    assert "list_counter_holds" in ROLE_TOOL_ALLOWLIST["ROLE_ADMIN"]
    assert "list_counter_holds" not in ROLE_TOOL_ALLOWLIST["ANONYMOUS"]
    assert "list_counter_holds" not in ROLE_TOOL_ALLOWLIST["ROLE_STUDENT"]

    scoped_staff = resolve_scoped_tools(role="ROLE_STAFF", query="danh sách giữ pin hold tại quầy")
    assert "list_counter_holds" in {t["function"]["name"] for t in scoped_staff}

    seen_requests: list[tuple[str, str, dict[str, str], str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(
            (
                request.method,
                request.url.path,
                dict(request.url.params),
                request.headers.get("authorization"),
            )
        )
        return httpx.Response(
            200,
            json=[
                {
                    "holdId": 101,
                    "counterId": 1,
                    "counterCode": "D9-T1",
                    "studentCode": "20235768",
                    "pickupCode": "PL-9001",
                    "needExtensionCord": False,
                    "status": "HELD",
                }
            ],
        )

    @asynccontextmanager
    async def fail_if_sql(*_args: Any, **_kwargs: Any):
        raise AssertionError("Direct SQL query on power_holds is forbidden!")
        yield  # pragma: no cover

    monkeypatch.setattr("app.core.db.get_db_dict_cursor", fail_if_sql)

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    bc = BackendClient(http_client=http_client)
    try:
        holds = await bc.lookup_active_holds_for_staff(
            "20235768",
            raw_token=staff_principal.raw_token or "",
            counter_id=1,
            language="vi",
        )
        assert len(holds) == 1
        assert holds[0]["pickupCode"] == "PL-9001"
        assert seen_requests[-1] == (
            "GET",
            "/api/v1/staff/holds",
            {"counterId": "1", "studentCode": "20235768", "status": "HELD"},
            f"Bearer {staff_principal.raw_token}",
        )
    finally:
        await http_client.aclose()


async def test_triage_admin_report_desk_status_action_contract(
    admin_principal: AiPrincipal,
) -> None:
    from app.agent.tools import TOOL_DEFINITIONS

    schema_props = TOOL_DEFINITIONS["triage_admin_report"]["function"]["parameters"]["properties"]
    assert schema_props["status"]["enum"] == ["RESOLVED", "DISMISSED"]
    assert schema_props["deskStatusAction"]["enum"] == [
        "KEEP",
        "SET_AVAILABLE",
        "SET_MAINTENANCE",
    ]

    class RecordingAdminBackend(StubBackendClient):
        def __init__(self) -> None:
            self.triage_calls: list[dict[str, Any]] = []

        async def triage_admin_report(
            self,
            raw_token: str,
            *,
            report_id: int,
            status: str,
            desk_status_action: str | None = None,
            resolution_note: str | None = None,
            language: str = "vi",
        ) -> dict[str, Any]:
            call = {
                "report_id": report_id,
                "status": status,
                "desk_status_action": desk_status_action,
                "resolution_note": resolution_note,
            }
            self.triage_calls.append(call)
            return {"reportId": report_id, "status": status, "deskStatusAction": desk_status_action}

    bc = RecordingAdminBackend()

    # Legacy mismatched enum strings and OPEN triage status MUST be rejected
    for bad_args in (
        {"reportId": 5, "status": "OPEN", "deskStatusAction": "KEEP"},
        {"reportId": 5, "status": "RESOLVED", "deskStatusAction": "AVAILABLE"},
        {"reportId": 5, "status": "RESOLVED", "deskStatusAction": "NO_CHANGE"},
        {"reportId": 5, "status": "RESOLVED", "deskStatusAction": "MAINTENANCE"},
    ):
        bad_out = await execute_tool_call(
            tool_name="triage_admin_report",
            args=bad_args,
            principal=admin_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert bad_out.is_error is True, f"Invalid args {bad_args} must fail validation"
        assert bad_out.output.get("code") == "VALIDATION_ERROR"
        assert bad_out.pending_action_spec is None

    # Backend DeskStatusAction enum values execute cleanly
    for valid_action in ("KEEP", "SET_AVAILABLE", "SET_MAINTENANCE"):
        ok_out = await execute_tool_call(
            tool_name="triage_admin_report",
            args={
                "reportId": 5,
                "status": "RESOLVED",
                "deskStatusAction": valid_action,
                "resolutionNote": "Verified",
            },
            principal=admin_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert ok_out.is_error is False, f"Valid action {valid_action} failed: {ok_out}"
        assert ok_out.pending_action_spec is not None
        assert ok_out.pending_action_spec["params"]["deskStatusAction"] == valid_action

        result, state_changed, _, _ = await execute_confirmed_action(
            tool_name="triage_admin_report",
            params=ok_out.pending_action_spec["params"],
            principal=admin_principal,
            language="en",
            client=bc,
        )
        assert result["deskStatusAction"] == valid_action
        assert state_changed == ["desk", "rooms"]

    assert [c["desk_status_action"] for c in bc.triage_calls] == [
        "KEEP",
        "SET_AVAILABLE",
        "SET_MAINTENANCE",
    ]


async def test_lookup_student_lending_supports_narrow_cross_counter_by_student_or_qr(
    staff_principal: AiPrincipal,
) -> None:
    from app.agent.tools import TOOL_DEFINITIONS
    from app.services.backend_client import BackendApiError, BackendClient

    tool_fn = TOOL_DEFINITIONS["lookup_student_lending"]["function"]
    schema_params = tool_fn["parameters"]
    assert "loanQr" in schema_params["properties"]
    assert "studentCode" not in schema_params.get("required", [])
    tool_desc = tool_fn["description"].lower()
    loan_qr_desc = schema_params["properties"]["loanQr"]["description"].lower()
    assert "powerlink://hold/" in tool_desc
    assert "not" in tool_desc and "pl-xxxx" in tool_desc
    assert "powerlink://hold/" in loan_qr_desc
    assert "not" in loan_qr_desc and "pl-xxxx" in loan_qr_desc

    # 1. BackendClient.lookup_staff_loans_narrow calls GET /api/v1/staff/loans/lookup
    #    ONLY for valid studentCode or canonical student-bound powerlink://hold/<PL-xxxx>/<studentCode>
    http_requests: list[tuple[str, str, dict[str, str]]] = []

    def http_handler(request: httpx.Request) -> httpx.Response:
        http_requests.append((request.method, request.url.path, dict(request.url.params)))
        return httpx.Response(
            200,
            json=[
                {
                    "loanId": 77,
                    "studentCode": "20235768",
                    "counterId": 2,
                    "counterCode": "TC-T1",
                    "batterySerial": "BAT-TC-01",
                    "status": "ACTIVE",
                    "checkedOutAt": "2026-12-05T02:00:00Z",
                    "dueAt": "2026-12-05T04:00:00Z",
                    "hasExtensionCord": False,
                }
            ],
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(http_handler))
    real_bc = BackendClient(http_client=mock_http)
    try:
        rows_by_qr = await real_bc.lookup_staff_loans_narrow(
            staff_principal.raw_token or "",
            loan_qr="powerlink://hold/PL-0077/20235768",
            language="vi",
        )
        assert len(rows_by_qr) == 1
        assert rows_by_qr[0]["counterCode"] == "TC-T1"
        assert http_requests[-1] == (
            "GET",
            "/api/v1/staff/loans/lookup",
            {"loanQr": "powerlink://hold/PL-0077/20235768"},
        )

        rows_by_student = await real_bc.lookup_staff_loans_narrow(
            staff_principal.raw_token or "",
            student_code="20235768",
            language="vi",
        )
        assert len(rows_by_student) == 1
        assert http_requests[-1] == (
            "GET",
            "/api/v1/staff/loans/lookup",
            {"studentCode": "20235768"},
        )

        before_rejected = len(http_requests)
        for bad_qr in (
            "PL-0077",
            "powerlink:hold:1:PL-0077",
            "powerlink:hold:PL-0077",
            "powerlink://hold/PL-0077/123",
        ):
            try:
                await real_bc.lookup_staff_loans_narrow(
                    staff_principal.raw_token or "",
                    loan_qr=bad_qr,
                    language="vi",
                )
                raise AssertionError(f"Expected BackendApiError(400) for {bad_qr}")
            except BackendApiError as exc:
                assert exc.status_code == 400
                assert exc.code == "VALIDATION_ERROR"
        assert len(http_requests) == before_rejected
    finally:
        await mock_http.aclose()

    # 2. Tool behavior for ROLE_STAFF (assigned D9-T1 id=1)
    class CrossCounterStubBackend(StubBackendClient):
        def __init__(self) -> None:
            self.narrow_calls: list[dict[str, Any]] = []
            self.hold_calls: list[dict[str, Any]] = []
            self.loan_list_calls: list[dict[str, Any]] = []
            self.canned_loans: list[dict[str, Any]] = []
            self.canned_holds: list[dict[str, Any]] = []

        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {"id": 1, "code": "D9-T1", "buildingCode": "D9", "availableBatteries": 5},
                {"id": 2, "code": "TC-T1", "buildingCode": "TC", "availableBatteries": 4},
            ]

        async def list_staff_loans(self, raw_token: str, **kwargs: Any) -> list[dict[str, Any]]:
            self.loan_list_calls.append(kwargs)
            return []

        async def lookup_staff_loans_narrow(
            self,
            raw_token: str,
            *,
            student_code: str | None = None,
            loan_qr: str | None = None,
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            self.narrow_calls.append({"student_code": student_code, "loan_qr": loan_qr})
            return list(self.canned_loans)

        async def lookup_active_holds_for_staff(
            self,
            student_code: str,
            *,
            raw_token: str = "",
            counter_id: int | None = None,
            language: str = "vi",
        ) -> list[dict[str, Any]]:
            self.hold_calls.append({"student_code": student_code, "counter_id": counter_id})
            return list(self.canned_holds)

    bc = CrossCounterStubBackend()

    # Missing both studentCode and loanQr -> VALIDATION_ERROR
    missing_out = await execute_tool_call(
        tool_name="lookup_student_lending",
        args={},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert missing_out.is_error is True
    assert missing_out.output.get("code") == "VALIDATION_ERROR"

    # Passing both studentCode and loanQr -> VALIDATION_ERROR (must match backend XOR contract)
    both_out = await execute_tool_call(
        tool_name="lookup_student_lending",
        args={"studentCode": "20235768", "loanQr": "powerlink://hold/PL-0077/20235768"},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert both_out.is_error is True
    assert both_out.output.get("code") == "VALIDATION_ERROR"
    assert bc.narrow_calls == []

    # Reject bare pickup codes, legacy powerlink:hold:*, and non-student-bound forms BEFORE backend call
    for bad_qr in (
        "PL-0066",
        "pl-0077",
        "powerlink:hold:66:PL-0066",
        "powerlink:hold:PL-0066",
        "77",
        "BAT-TC-01",
        "%",
        "powerlink://hold/PL-0009/123",
        "powerlink://hold/PL-0009/" + ("A" * 160),
    ):
        rejected_qr_out = await execute_tool_call(
            tool_name="lookup_student_lending",
            args={"loanQr": bad_qr},
            principal=staff_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert rejected_qr_out.is_error is True, f"Expected VALIDATION_ERROR for loanQr={bad_qr!r}"
        assert rejected_qr_out.output.get("code") == "VALIDATION_ERROR"
        assert "powerlink://hold/" in rejected_qr_out.output.get("detail", "")
    assert bc.narrow_calls == []
    assert bc.hold_calls == []

    # Reject invalid studentCode format BEFORE backend call
    for bad_student in ("abc", "2023%"):
        rejected_student_out = await execute_tool_call(
            tool_name="lookup_student_lending",
            args={"studentCode": bad_student},
            principal=staff_principal,
            language="en",
            student_auto_tools_enabled=True,
            client=bc,
        )
        assert rejected_student_out.is_error is True, f"Expected VALIDATION_ERROR for {bad_student!r}"
        assert rejected_student_out.output.get("code") == "VALIDATION_ERROR"
    assert bc.narrow_calls == []

    # Cross-counter lookup by studentCode finds TC-T1 loan while holds remain scoped to D9-T1 (id=1)
    bc.canned_loans = [
        {
            "loanId": 77,
            "studentCode": "20235768",
            "counterId": 2,
            "counterCode": "TC-T1",
            "batterySerial": "BAT-TC-01",
            "status": "ACTIVE",
        }
    ]
    bc.canned_holds = [{"holdId": 9, "counterId": 1, "counterCode": "D9-T1", "pickupCode": "PL-0009"}]
    by_student = await execute_tool_call(
        tool_name="lookup_student_lending",
        args={"studentCode": "20235768"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert by_student.is_error is False
    assert by_student.output["loans"][0]["counterCode"] == "TC-T1"
    assert by_student.output["activeHolds"][0]["counterCode"] == "D9-T1"
    assert bc.narrow_calls[-1] == {"student_code": "20235768", "loan_qr": None}
    assert bc.hold_calls[-1] == {"student_code": "20235768", "counter_id": 1}
    assert bc.loan_list_calls == []

    # Lookup by canonical powerlink://hold/PL-0009/20235768 resolves studentCode even when loans=[]
    bc.canned_loans = []
    bc.hold_calls.clear()
    by_canonical_qr = await execute_tool_call(
        tool_name="lookup_student_lending",
        args={"loanQr": "powerlink://hold/PL-0009/20235768"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert by_canonical_qr.is_error is False
    assert by_canonical_qr.output["studentCode"] == "20235768"
    assert len(by_canonical_qr.output["activeHolds"]) == 1
    assert bc.narrow_calls[-1] == {"student_code": None, "loan_qr": "powerlink://hold/PL-0009/20235768"}
    assert bc.hold_calls[-1] == {"student_code": "20235768", "counter_id": 1}

    # Lookup by canonical student-bound hold QR (case-insensitive + trailing slash) normalizes & returns loan
    bc.canned_loans = [
        {
            "loanId": 77,
            "studentCode": "20235768",
            "counterId": 2,
            "counterCode": "TC-T1",
            "batterySerial": "BAT-TC-01",
            "status": "ACTIVE",
        }
    ]
    by_canonical_qr_hit = await execute_tool_call(
        tool_name="lookup_student_lending",
        args={"loanQr": "POWERLINK://HOLD/pl-0077/20235768/"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert by_canonical_qr_hit.is_error is False
    assert by_canonical_qr_hit.output["studentCode"] == "20235768"
    assert by_canonical_qr_hit.output["loans"][0]["counterCode"] == "TC-T1"
    assert bc.narrow_calls[-1] == {"student_code": None, "loan_qr": "powerlink://hold/PL-0077/20235768"}
    assert bc.hold_calls[-1] == {"student_code": "20235768", "counter_id": 1}

    # list_counter_loans & list_counter_holds stay strictly counter-scoped
    cross_loans = await execute_tool_call(
        tool_name="list_counter_loans",
        args={"counterCode": "TC-T1"},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert cross_loans.is_error is True
    assert cross_loans.output["code"] == "FORBIDDEN_TOOL_SCOPE"

    cross_holds = await execute_tool_call(
        tool_name="list_counter_holds",
        args={"counterId": 2},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=bc,
    )
    assert cross_holds.is_error is True
    assert cross_holds.output["code"] == "FORBIDDEN_TOOL_SCOPE"

