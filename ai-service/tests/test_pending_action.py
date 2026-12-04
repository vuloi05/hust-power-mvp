"""Tests for pendingAction (username, role) binding, HMAC, TTL, IDOR 403, and atomic replay 409."""

import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.agent.tools import ALL_MUTATION_TOOLS
from app.core.errors import ApiProblemError
from app.core.security import AiPrincipal
from app.main import app
from app.routers import chat as chat_router
from app.services.config_service import AiConfigView
from app.services.conversation_service import (
    ConversationService,
    build_pending_action_record,
    public_pending_action_view,
    sign_pending_action,
    verify_pending_action_hmac,
)


def _fake_db_with_row(row_state: dict[str, Any]):
    class FakeCursor:
        def __init__(self) -> None:
            self._next: Any = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, params=None) -> None:
            norm = " ".join(sql.split())
            if norm.startswith("SELECT m.id"):
                self._next = dict(row_state) if row_state.get("exists") else None
            elif "UPDATE ai_messages SET pending_action" in norm and "EXPIRED" in norm:
                row_state["pending_action"]["status"] = "EXPIRED"
                self._next = None
            elif "UPDATE ai_messages m SET pending_action" in norm and "EXECUTING" in norm:
                pending = row_state["pending_action"]
                if pending["status"] == "PENDING" and row_state.get("allow_claim", True):
                    pending["status"] = "EXECUTING"
                    self._next = {"pending_action": dict(pending)}
                else:
                    self._next = None

        async def fetchone(self):
            return self._next

    @asynccontextmanager
    async def ctx():
        yield FakeCursor()

    return ctx


async def test_pending_action_idor_expired_and_atomic_replay(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    now = datetime(2026, 12, 3, 7, 0, 0, tzinfo=UTC)
    svc = ConversationService(now_fn=lambda: now)

    record = build_pending_action_record(
        conversation_id="11111111-1111-1111-1111-111111111111",
        principal=student_principal,
        tool="create_hold_5m",
        params={"counterId": 1, "needExtensionCord": True},
        summary="Giữ pin 100W",
        ttl_seconds=300,
        now=now,
    )
    public_view = public_pending_action_view(record)
    assert public_view is not None
    assert "hmac" not in public_view
    assert "username" not in public_view

    row_state: dict[str, Any] = {
        "exists": True,
        "id": 99,
        "conversation_id": "11111111-1111-1111-1111-111111111111",
        "conv_username": "20235768",
        "pending_action": dict(record),
    }
    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", _fake_db_with_row(row_state))

    # 1. IDOR: different student cannot claim
    other_student = AiPrincipal(user_id=99, username="20225678", role="ROLE_STUDENT", student_code="20225678")
    try:
        await svc.claim_pending_action(
            action_id=record["actionId"],
            principal=other_student,
            conversation_id=None,
            lang="vi",
            allowed_tools=ALL_MUTATION_TOOLS,
        )
        raise AssertionError("Expected 403 IDOR rejection")
    except ApiProblemError as exc:
        assert exc.status_code == 403

    # 2. Valid owner claim succeeds once, second replay fails with 409
    msg_id, conv_id, claimed = await svc.claim_pending_action(
        action_id=record["actionId"],
        principal=student_principal,
        conversation_id=record["conversationId"],
        lang="vi",
        allowed_tools=ALL_MUTATION_TOOLS,
    )
    assert msg_id == 99
    assert conv_id == record["conversationId"]
    assert claimed["status"] == "EXECUTING"

    try:
        await svc.claim_pending_action(
            action_id=record["actionId"],
            principal=student_principal,
            conversation_id=None,
            lang="vi",
            allowed_tools=ALL_MUTATION_TOOLS,
        )
        raise AssertionError("Expected 409 replay rejection")
    except ApiProblemError as exc:
        assert exc.status_code == 409
        assert exc.code == "INVALID_STATE_TRANSITION"

    # 3. Expired TTL returns 409 HOLD_EXPIRED
    expired_rec = build_pending_action_record(
        conversation_id="11111111-1111-1111-1111-111111111111",
        principal=student_principal,
        tool="create_hold_5m",
        params={"counterId": 1},
        summary="Expired",
        ttl_seconds=30,
        now=now - timedelta(minutes=10),
    )
    row_state["pending_action"] = dict(expired_rec)
    try:
        await svc.claim_pending_action(
            action_id=expired_rec["actionId"],
            principal=student_principal,
            conversation_id=None,
            lang="vi",
            allowed_tools=ALL_MUTATION_TOOLS,
        )
        raise AssertionError("Expected 409 HOLD_EXPIRED")
    except ApiProblemError as exc:
        assert exc.status_code == 409
        assert exc.code == "HOLD_EXPIRED"


def test_verify_pending_action_hmac_rejects_non_dict_params(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    expires_at = "2099-01-01T00:00:00+00:00"
    signature = sign_pending_action(
        action_id="act-empty-params",
        conversation_id="11111111-1111-1111-1111-111111111111",
        username="20235768",
        user_role="ROLE_STUDENT",
        tool="leave_desk",
        params={},
        expires_at=expires_at,
    )
    base_payload: dict[str, Any] = {
        "actionId": "act-empty-params",
        "conversationId": "11111111-1111-1111-1111-111111111111",
        "username": "20235768",
        "userRole": "ROLE_STUDENT",
        "tool": "leave_desk",
        "params": {},
        "expiresAt": expires_at,
        "hmac": signature,
    }
    assert verify_pending_action_hmac(base_payload) is True

    for invalid_params in (None, "bad", [], 123):
        tampered = dict(base_payload)
        tampered["params"] = invalid_params
        assert verify_pending_action_hmac(tampered) is False

    missing_params = dict(base_payload)
    missing_params.pop("params")
    assert verify_pending_action_hmac(missing_params) is False


async def test_confirm_action_rejects_hmac_tampering_and_concurrent_gather_race(
    monkeypatch,
    student_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    now = datetime(2026, 12, 3, 7, 30, 0, tzinfo=UTC)
    real_conv_svc = ConversationService(now_fn=lambda: now)
    conv_id = "11111111-1111-1111-1111-111111111111"

    record = build_pending_action_record(
        conversation_id=conv_id,
        principal=student_principal,
        tool="create_hold_5m",
        params={"counterId": 1, "needExtensionCord": False},
        summary="Giữ pin D9-T1",
        ttl_seconds=300,
        now=now,
    )
    row_state: dict[str, Any] = {
        "exists": True,
        "id": 201,
        "conversation_id": conv_id,
        "conv_username": student_principal.username,
        "pending_action": dict(record),
    }

    claim_lock = asyncio.Lock()

    class RaceConfirmCursor:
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
                if row_state.get("exists") and pending and pending.get("actionId") == params[-1]:
                    self._next = {
                        "id": row_state["id"],
                        "conversation_id": row_state["conversation_id"],
                        "conv_username": row_state["conv_username"],
                        "pending_action": dict(pending),
                    }
                else:
                    self._next = None
            elif "UPDATE ai_messages m SET pending_action" in norm and "EXECUTING" in norm:
                # Simulate PostgreSQL row-level UPDATE lock serialization.
                async with claim_lock:
                    pending = row_state["pending_action"]
                    if pending["status"] == "PENDING":
                        pending["status"] = "EXECUTING"
                        self._next = {"pending_action": dict(pending)}
                    else:
                        self._next = None
            elif "UPDATE ai_messages SET pending_action" in norm and "consumedAt" in norm:
                row_state["pending_action"]["status"] = params[0].strip('"')
                self._next = None
            elif norm.startswith("INSERT INTO ai_messages"):
                self._next = {"id": 500}
            else:
                self._next = None

        async def fetchone(self):
            return self._next

    @asynccontextmanager
    async def fake_race_db():
        yield RaceConfirmCursor()

    class StubCfg:
        async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
            return AiConfigView(student_auto_tools_enabled=True)

    backend_calls: list[int] = []

    class SlowStubBackend:
        async def create_hold(self, _raw_token: str, *, counter_id: int, **_kwargs: Any) -> dict[str, Any]:
            backend_calls.append(counter_id)
            await asyncio.sleep(0.02)
            return {"holdId": 900, "pickupCode": "PL-9001", "counterCode": "D9-T1", "status": "HELD"}

    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", fake_race_db)
    monkeypatch.setattr(chat_router, "conversation_service", real_conv_svc)
    monkeypatch.setattr(chat_router, "config_service", StubCfg())
    monkeypatch.setattr("app.agent.tools.backend_client", SlowStubBackend())
    monkeypatch.setattr("app.agent.tools.config_service", StubCfg())

    app.dependency_overrides[chat_router.get_principal_dep] = lambda: student_principal
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Tampered params in DB row -> 403, keeps PENDING, 0 backend calls
            tampered_params = dict(record)
            tampered_params["params"] = {"counterId": 999, "needExtensionCord": False}
            row_state["pending_action"] = tampered_params
            r_tamper_params = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": record["actionId"]},
            )
            assert r_tamper_params.status_code == 403
            assert row_state["pending_action"]["status"] == "PENDING"
            assert backend_calls == []

            # 2. Tampered HMAC signature -> 403, keeps PENDING, 0 backend calls
            tampered_hmac = dict(record)
            tampered_hmac["hmac"] = "0" * 64
            row_state["pending_action"] = tampered_hmac
            r_tamper_hmac = await client.post(
                "/api/v1/ai/actions/confirm",
                json={"actionId": record["actionId"]},
            )
            assert r_tamper_hmac.status_code == 403
            assert row_state["pending_action"]["status"] == "PENDING"
            assert backend_calls == []

            # 3. Concurrent asyncio.gather race on valid pendingAction -> 1x 200, 1x 409
            row_state["pending_action"] = dict(record)
            r1, r2 = await asyncio.gather(
                client.post("/api/v1/ai/actions/confirm", json={"actionId": record["actionId"]}),
                client.post("/api/v1/ai/actions/confirm", json={"actionId": record["actionId"]}),
            )
            statuses = sorted([r1.status_code, r2.status_code])
            assert statuses == [200, 409]
            conflict_resp = r1 if r1.status_code == 409 else r2
            assert conflict_resp.json()["code"] == "INVALID_STATE_TRANSITION"
            assert backend_calls == [1]
    finally:
        app.dependency_overrides.clear()
