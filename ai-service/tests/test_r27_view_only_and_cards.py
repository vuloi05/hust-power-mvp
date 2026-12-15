"""Round 27 T2e (view-only & room codes) and T6 (zero-secret typed cards & role gating) tests."""

import json
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import httpx

from app.agent.cards import (
    build_cards_for_confirmed_action,
    build_cards_from_tool_outputs,
    sanitize_cards_for_principal,
)
from app.agent.orchestrator import AiOrchestrator
from app.agent.tools import (
    execute_tool_call,
    extract_building_code_from_room,
    is_safe_ai_link,
)
from app.core.llm_router import LlmRouter
from app.core.security import ANONYMOUS_PRINCIPAL, AiPrincipal
from app.main import app
from app.routers import chat as chat_router
from app.services.backend_client import BackendApiError, BackendClient
from app.services.config_service import AiConfigView
from app.services.conversation_service import ConversationService, build_pending_action_record
from app.state import runtime_state
from tests.test_agent_and_routes import StubBackendClient, StubConfigService


class ContextualCampusBackendClient(StubBackendClient):
    async def get_floor_map(
        self,
        building_code: str,
        floor_number: int,
        *,
        shift_code: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        return {
            "buildingCode": building_code,
            "floorNumber": floor_number,
            "viewOnly": building_code in ("C7", "D3-5", "B1"),
            "floorMeta": {
                "floorNumber": floor_number,
                "functionCode": "UNVERIFIED" if (building_code == "C7" and floor_number == 4) else "LECTURE",
                "hasVerifiedRooms": not (building_code == "C7" and floor_number == 4),
            },
            "rooms": [],
            "contextualGuidance": {
                "nearestActiveBuildingCode": "TQB" if building_code in ("C7", "B1") else "D4",
            },
        }

    async def get_room_map(
        self,
        room_code: str,
        *,
        shift_code: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        normalized = "D3-5-201" if room_code.upper() in ("D3,5-201", "D3-5-201") else room_code.upper()
        b_code = extract_building_code_from_room(normalized)
        return {
            "room": {
                "code": normalized,
                "buildingCode": b_code,
                "capacitySeats": None if b_code == "C7" else 60,
                "viewOnly": b_code in ("C7", "D3-5", "B1"),
            },
            "desks": [],
            "viewOnly": b_code in ("C7", "D3-5", "B1"),
            "contextualGuidance": (
                {"nearestActiveBuildingCode": "D4" if b_code == "D3-5" else "TQB"}
                if b_code in ("C7", "D3-5", "B1")
                else None
            ),
        }

    async def search_rooms(self, **kwargs: Any) -> dict[str, Any]:
        b_code = str(kwargs.get("buildingCode") or "C7").upper()
        return {
            "rooms": [
                {
                    "code": "C7-614M",
                    "buildingCode": "C7",
                    "capacitySeats": None,
                    "viewOnly": True,
                }
            ],
            "excludedViewOnlyCount": 6,
            "contextualGuidance": {"nearestActiveBuildingCode": "TQB"} if b_code == "C7" else None,
        }

    async def get_my_active_desk(self, raw_token: str, language: str = "vi") -> dict[str, Any] | None:
        return {"deskId": 12, "sessionId": 34, "roomCode": "D3-5-201", "deskCode": "A1"}


def test_t2e_extract_building_code_and_backend_client_safe_comma() -> None:
    assert extract_building_code_from_room("D3-5-201") == "D3-5"
    assert extract_building_code_from_room("D3,5-201") == "D3-5"
    assert extract_building_code_from_room("C7-614M") == "C7"
    assert extract_building_code_from_room("B1-HOI-TRUONG") == "B1"
    assert extract_building_code_from_room("D9-306") == "D9"


async def test_t2e_safe_code_allows_comma_and_rejects_traversal(
    student_principal: AiPrincipal,
) -> None:
    seen_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_paths.append(request.url.raw_path.decode("ascii"))
        return httpx.Response(200, json={"room": {"code": "D3-5-201", "buildingCode": "D3-5"}, "desks": []})

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    bc = BackendClient(http_client=http_client)
    try:
        for valid_code in ("D3,5-201", "D3-5-201", "C7-614M", "B1-HOI-TRUONG"):
            await bc.get_room_map(valid_code)
        assert "/api/v1/rooms/D3%2C5-201/map" in seen_paths

        for bad_code in ("..", ".", "D9/306", "D9\\306", "D9-306?x=1", "D9-306#f"):
            try:
                await bc.get_room_map(bad_code)
                raise AssertionError(f"Expected BackendApiError for {bad_code!r}")
            except BackendApiError as exc:
                assert exc.status_code == 400
                assert exc.code == "VALIDATION_ERROR"
    finally:
        await http_client.aclose()

    campus_bc = ContextualCampusBackendClient()

    room_outcome = await execute_tool_call(
        tool_name="get_room_map",
        args={"roomCode": "D3,5-201"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=campus_bc,
    )
    assert room_outcome.is_error is False
    assert room_outcome.output["viewOnly"] is True
    assert {"label": "D3-5-201", "to": "/map/D3-5/D3-5-201"} in (room_outcome.links or [])
    assert {"label": "D4", "to": "/map/D4"} in (room_outcome.links or [])

    floor_outcome = await execute_tool_call(
        tool_name="get_floor_map",
        args={"buildingCode": "C7", "floorNumber": 4},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=campus_bc,
    )
    assert floor_outcome.is_error is False
    assert floor_outcome.output["floorMeta"]["hasVerifiedRooms"] is False
    assert {"label": "C7 F4", "to": "/map/C7/floor/4"} in (floor_outcome.links or [])
    assert {"label": "TQB", "to": "/map/TQB"} in (floor_outcome.links or [])

    search_outcome = await execute_tool_call(
        tool_name="search_rooms",
        args={"buildingCode": "C7"},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=campus_bc,
    )
    assert search_outcome.is_error is False
    assert search_outcome.output["excludedViewOnlyCount"] == 6
    assert {"label": "C7-614M", "to": "/map/C7/C7-614M"} in (search_outcome.links or [])

    desk_outcome = await execute_tool_call(
        tool_name="get_my_active_desk",
        args={},
        principal=student_principal,
        language="vi",
        student_auto_tools_enabled=True,
        client=campus_bc,
    )
    assert {"label": "D3-5-201", "to": "/map/D3-5/D3-5-201"} in (desk_outcome.links or [])


def test_t6e_safe_links_reject_protocol_relative_and_traversal() -> None:
    assert is_safe_ai_link("/map/D3-5/D3-5-201") is True
    assert is_safe_ai_link("/lending") is True
    assert is_safe_ai_link("//evil.com/phish") is False
    assert is_safe_ai_link("https://evil.com/map") is False
    assert is_safe_ai_link("/map/../../etc/passwd") is False
    assert is_safe_ai_link("/map/%2e%2e/admin") is False
    assert is_safe_ai_link("/map\\evil") is False


def test_t6_cards_strip_secrets_and_enforce_student_role_gating(
    student_principal: AiPrincipal,
    staff_principal: AiPrincipal,
    admin_principal: AiPrincipal,
) -> None:
    lending_payload = {
        "activeHold": {
            "holdId": 101,
            "pickupCode": "PL-1010",
            "qrPayload": "powerlink://hold/PL-1010/20235768",
            "counterCode": "D9-T1",
            "status": "HELD",
            "needExtensionCord": True,
            "requestedLoanMinutes": 90,
            "heldAt": "2026-12-10T10:00:00Z",
            "expiresAt": "2026-12-10T10:05:00Z",
        },
        "activeLoan": {
            "loanId": 202,
            "counterCode": "TQB-T3",
            "batterySerial": "PL-B202",
            "batteryChargePercent": 98,
            "hasExtensionCord": False,
            "status": "ACTIVE",
            "checkedOutAt": "2026-12-10T08:00:00Z",
            "dueAt": "2026-12-10T10:00:00Z",
            "extensionCount": 1,
            "maxExtensions": 2,
        },
    }
    counters_payload = {
        "counters": [
            {"code": "D9-T1", "locationNoteVi": "Sảnh tầng 1 tòa D9", "locationNoteEn": "D9 Floor 1"},
            {"code": "TQB-T3", "locationNoteVi": "Quầy tầng 3 TQB", "locationNoteEn": "TQB Floor 3"},
        ]
    }
    tool_outputs: list[tuple[str, dict[str, Any]]] = [
        ("list_counters", counters_payload),
        ("get_my_lending_status", lending_payload),
    ]

    student_cards = build_cards_from_tool_outputs(
        principal=student_principal,
        tool_outputs=tool_outputs,
        language="vi",
    )
    assert len(student_cards) == 2
    hold_card, loan_card = student_cards
    assert hold_card["type"] == "HOLD_QR"
    assert hold_card["holdId"] == 101
    assert hold_card["pickupCode"] == "PL-1010"
    assert hold_card["counterCode"] == "D9-T1"
    assert hold_card["counterName"] == "Sảnh tầng 1 tòa D9"
    assert hold_card["needExtensionCord"] is True
    assert hold_card["requestedLoanMinutes"] == 90
    assert "qrPayload" not in hold_card
    assert "powerlink://hold/" not in json.dumps(student_cards)

    assert loan_card["type"] == "LOAN_TIMER"
    assert loan_card["loanId"] == 202
    assert loan_card["counterCode"] == "TQB-T3"
    assert loan_card["counterName"] == "Quầy tầng 3 TQB"
    assert loan_card["batterySerial"] == "PL-B202"
    assert loan_card["batteryChargePercent"] == 98
    assert loan_card["extensionCount"] == 1
    assert loan_card["maxExtensions"] == 2

    # Role gating: staff, admin, and anonymous receive zero student cards.
    for non_student in (staff_principal, admin_principal, ANONYMOUS_PRINCIPAL):
        assert (
            build_cards_from_tool_outputs(principal=non_student, tool_outputs=tool_outputs, language="vi")
            == []
        )
        assert (
            build_cards_for_confirmed_action(
                principal=non_student,
                tool_name="create_hold_5m",
                result=lending_payload["activeHold"],
                language="vi",
            )
            == []
        )
        assert sanitize_cards_for_principal(student_cards, principal=non_student, language="vi") == []

    # Even if persisted DB JSON ever carried a secret key, sanitizer strips it before returning history.
    tampered = [{**hold_card, "qrPayload": "powerlink://hold/LEAK/20235768", "hmac": "deadbeef"}]
    cleaned = sanitize_cards_for_principal(tampered, principal=student_principal, language="vi")
    assert len(cleaned) == 1
    assert "qrPayload" not in cleaned[0]
    assert "hmac" not in cleaned[0]


async def test_t6_confirm_chat_and_history_persist_and_reload_zero_secret_cards(
    monkeypatch,
    student_principal: AiPrincipal,
    staff_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    now = datetime(2026, 12, 10, 10, 0, 0, tzinfo=UTC)
    real_conv_svc = ConversationService(now_fn=lambda: now)
    stored_convs: dict[str, dict[str, Any]] = {}
    stored_msgs: list[dict[str, Any]] = []
    next_msg_id = 1

    class PersistenceCursor:
        def __init__(self) -> None:
            self._one: Any = None
            self._many: list[Any] = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, params=None) -> None:
            nonlocal next_msg_id
            norm = " ".join(sql.split())
            if norm.startswith("INSERT INTO ai_conversations"):
                if params[0] not in stored_convs:
                    stored_convs[params[0]] = {
                        "id": params[0],
                        "username": params[2],
                        "user_role": params[3],
                        "title": params[4],
                        "language": params[5],
                        "message_count": 0,
                        "created_at": now,
                        "updated_at": now,
                    }
                self._one = None
            elif norm.startswith("SELECT id, username, user_role FROM ai_conversations"):
                row = stored_convs.get(params[0])
                self._one = dict(row) if row else None
            elif norm.startswith("SELECT id, title, user_role"):
                self._many = [dict(v) for v in stored_convs.values() if v["username"] == params[0]]
            elif norm.startswith("SELECT id, username, title"):
                row = stored_convs.get(params[0])
                self._one = dict(row) if row else None
            elif norm.startswith("SELECT role, content FROM ai_messages"):
                self._many = []
            elif norm.startswith("INSERT INTO ai_messages"):
                msg_id = next_msg_id
                next_msg_id += 1
                pending_obj = params[4].obj if params[4] is not None else None
                stored_msgs.append(
                    {
                        "id": msg_id,
                        "conversation_id": params[0],
                        "role": params[1],
                        "content": params[2],
                        "tools_used": params[3].obj,
                        "pending_action": pending_obj,
                        "state_changed": params[5].obj,
                        "links": params[6].obj,
                        "cards": params[7].obj,
                        "provider": params[8],
                        "model": params[9],
                        "prompt_tokens": params[10],
                        "completion_tokens": params[11],
                        "latency_ms": params[12],
                        "created_at": now,
                    }
                )
                self._one = {"id": msg_id}
            elif norm.startswith("UPDATE ai_conversations SET message_count"):
                conv = stored_convs.get(params[0])
                if conv:
                    conv["message_count"] += 1
                self._one = None
            elif norm.startswith("SELECT id, role, content, tools_used"):
                self._many = [dict(m) for m in stored_msgs if m["conversation_id"] == params[0]]
            elif norm.startswith("SELECT m.id, m.conversation_id"):
                act_id = params[-1]
                found = next(
                    (
                        m
                        for m in stored_msgs
                        if isinstance(m.get("pending_action"), dict)
                        and m["pending_action"].get("actionId") == act_id
                    ),
                    None,
                )
                if found:
                    conv = stored_convs[found["conversation_id"]]
                    self._one = {
                        "id": found["id"],
                        "conversation_id": found["conversation_id"],
                        "conv_username": conv["username"],
                        "pending_action": dict(found["pending_action"]),
                    }
                else:
                    self._one = None
            elif norm.startswith("UPDATE ai_messages m SET pending_action"):
                act_id = params[2]
                found = next(
                    (
                        m
                        for m in stored_msgs
                        if isinstance(m.get("pending_action"), dict)
                        and m["pending_action"].get("actionId") == act_id
                        and m["pending_action"].get("status") == "PENDING"
                    ),
                    None,
                )
                if found:
                    found["pending_action"]["status"] = "EXECUTING"
                    self._one = {"pending_action": dict(found["pending_action"])}
                else:
                    self._one = None
            elif norm.startswith("UPDATE ai_messages SET pending_action"):
                self._one = None

        async def fetchone(self):
            return self._one

        async def fetchall(self):
            return self._many

    @asynccontextmanager
    async def fake_db():
        yield PersistenceCursor()

    class HoldConfirmBackend(StubBackendClient):
        async def list_counters(self, *, building_code=None, language: str = "vi") -> list[dict[str, Any]]:
            return [
                {
                    "id": 1,
                    "code": "D9-T1",
                    "buildingCode": "D9",
                    "floorNumber": 1,
                    "locationNoteVi": "Quầy tầng 1 D9",
                    "availableBatteries": 5,
                    "totalBatteries": 10,
                    "availableExtensionCords": 4,
                }
            ]

        async def create_hold(
            self,
            raw_token: str,
            *,
            counter_id: int,
            need_extension_cord: bool = False,
            laptop_battery_percent=None,
            requested_loan_minutes: int | None = None,
            language: str = "vi",
        ) -> dict[str, Any]:
            return {
                "holdId": 501,
                "pickupCode": "PL-8899",
                "qrPayload": "powerlink://hold/PL-8899/20235768",
                "counterCode": "D9-T1",
                "status": "HELD",
                "needExtensionCord": need_extension_cord,
                "requestedLoanMinutes": requested_loan_minutes or 120,
                "heldAt": "2026-12-10T10:00:00Z",
                "expiresAt": "2026-12-10T10:05:00Z",
            }

        async def extend_loan(
            self, raw_token: str, *, loan_id: int, extend_minutes: int, language: str = "vi"
        ) -> dict[str, Any]:
            return {
                "loanId": loan_id,
                "counterCode": "D9-T1",
                "batterySerial": "PL-BAT-501",
                "batteryChargePercent": 92,
                "hasExtensionCord": False,
                "status": "ACTIVE",
                "checkedOutAt": "2026-12-10T08:00:00Z",
                "dueAt": "2026-12-10T10:30:00Z",
                "extensionCount": 1,
                "maxExtensions": 2,
            }

    def llm_handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        if payload.get("stream"):
            usage_line = (
                'data: {"choices":[],"usage":'
                '{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}\n\n'
            )
            sse = (
                'data: {"choices":[{"delta":{"content":"Đã chuẩn bị giữ pin tại D9-T1."}}]}\n\n'
                f"{usage_line}"
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        msgs = payload.get("messages") or []
        if not any(m.get("role") == "tool" for m in msgs):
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
                    "usage": {"prompt_tokens": 12, "completion_tokens": 8},
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": "Đã chuẩn bị giữ pin tại D9-T1."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 12, "completion_tokens": 8},
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(llm_handler))
    router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
    hold_bc = HoldConfirmBackend()
    stub_cfg = StubConfigService(AiConfigView(student_auto_tools_enabled=True))
    orch = AiOrchestrator(llm_router=router, config_svc=stub_cfg, conv_svc=real_conv_svc, bc=hold_bc)
    runtime_state.set_orchestrator(orch)

    async def fake_usage(**_kwargs: Any) -> None:
        return None

    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", fake_db)
    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", fake_usage)
    monkeypatch.setattr(chat_router, "conversation_service", real_conv_svc)
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    monkeypatch.setattr("app.agent.tools.backend_client", hold_bc)
    monkeypatch.setattr("app.agent.tools.config_service", stub_cfg)

    app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            conv_id = "44444444-4444-4444-4444-444444444444"
            r_chat = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "Giữ pin giúp mình ở D9-T1",
                    "conversationId": conv_id,
                    "language": "vi",
                    "stream": False,
                },
            )
            assert r_chat.status_code == 200
            action_id = r_chat.json()["pendingAction"]["actionId"]

            r_confirm = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": action_id, "conversationId": conv_id},
            )
            assert r_confirm.status_code == 200
            conf_json = r_confirm.json()
            assert len(conf_json["cards"]) == 1
            card = conf_json["cards"][0]
            assert card["type"] == "HOLD_QR"
            assert card["holdId"] == 501
            assert card["pickupCode"] == "PL-8899"
            assert card["counterCode"] == "D9-T1"
            assert card["counterName"] == "Quầy tầng 1 D9"
            assert card["status"] == "HELD"
            assert "qrPayload" not in card
            assert "powerlink://hold/" not in json.dumps(conf_json["cards"])

            # History reload returns persisted zero-secret card on the tool message.
            r_hist = await client.get(f"/api/v1/ai/history?conversationId={conv_id}")
            assert r_hist.status_code == 200
            hist_msgs = r_hist.json()["messages"]
            cards_in_hist = [c for m in hist_msgs for c in m.get("cards", [])]
            assert len(cards_in_hist) == 1
            assert cards_in_hist[0]["type"] == "HOLD_QR"
            assert cards_in_hist[0]["holdId"] == 501
            assert "qrPayload" not in cards_in_hist[0]

            # extend_loan confirm emits LOAN_TIMER card.
            ext_rec = build_pending_action_record(
                conversation_id=conv_id,
                principal=student_principal,
                tool="extend_loan",
                params={"loanId": 88, "extendMinutes": 30},
                summary="Gia hạn 30 phút",
                ttl_seconds=300,
                now=now,
            )
            await real_conv_svc.append_message(
                conversation_id=conv_id,
                role="assistant",
                content="Xác nhận gia hạn",
                pending_action=ext_rec,
            )
            r_ext = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": ext_rec["actionId"], "conversationId": conv_id},
            )
            assert r_ext.status_code == 200
            ext_cards = r_ext.json()["cards"]
            assert len(ext_cards) == 1
            assert ext_cards[0]["type"] == "LOAN_TIMER"
            assert ext_cards[0]["loanId"] == 88
            assert ext_cards[0]["counterName"] == "Quầy tầng 1 D9"

            # Staff role receives zero student cards even on staff confirm.
            staff_conv_id = "55555555-5555-5555-5555-555555555555"
            await real_conv_svc.ensure_conversation(
                conversation_id=staff_conv_id,
                principal=staff_principal,
                language="vi",
                first_message="Restock",
            )
            staff_rec = build_pending_action_record(
                conversation_id=staff_conv_id,
                principal=staff_principal,
                tool="staff_restock",
                params={"counterId": 1, "counterCode": "D9-T1", "addedBatteries": 2},
                summary="Restock",
                ttl_seconds=300,
                now=now,
            )
            await real_conv_svc.append_message(
                conversation_id=staff_conv_id,
                role="assistant",
                content="Xác nhận nhập kho",
                pending_action=staff_rec,
            )

            class StaffRestockBackend(HoldConfirmBackend):
                async def staff_restock(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
                    return {"counterId": 1, "availableBatteries": 7}

            monkeypatch.setattr("app.agent.tools.backend_client", StaffRestockBackend())
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: staff_principal
            r_staff_conf = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": staff_rec["actionId"], "conversationId": staff_conv_id},
            )
            assert r_staff_conf.status_code == 200
            assert r_staff_conf.json()["cards"] == []
    finally:
        app.dependency_overrides.clear()
        await mock_http.aclose()
