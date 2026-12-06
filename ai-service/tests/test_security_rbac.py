"""Tests for Zero-Trust HS256 JWT parity, app_users revocation, RBAC tool scoping, and 429 limits."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import httpx
from starlette.requests import Request

from app.agent.orchestrator import AiOrchestrator
from app.agent.tools import (
    ADMIN_MUTATION_TOOLS,
    PUBLIC_READ_TOOLS,
    ROLE_TOOL_ALLOWLIST,
    STUDENT_MUTATION_TOOLS,
    execute_confirmed_action,
    execute_tool_call,
    resolve_scoped_tools,
)
from app.core.errors import ApiProblemError
from app.core.llm_router import LlmRouter
from app.core.rate_limiter import RoleRateLimiter
from app.core.security import ANONYMOUS_PRINCIPAL, AiPrincipal, verify_request_principal
from app.main import app
from app.routers import admin as admin_router
from app.routers import chat as chat_router
from app.services.config_service import AiConfigUpdateRequest, AiConfigView, ConfigService
from app.services.conversation_service import ConversationService, build_pending_action_record
from app.state import runtime_state
from tests.conftest import TEST_AUTH_SECRET, TEST_JWT_ISSUER, mint_hs256_jwt


def _make_request(headers: list[tuple[bytes, bytes]] | None = None) -> Request:
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/v1/ai/chat",
        "headers": headers or [],
        "client": ("127.0.0.1", 50000),
    }
    return Request(scope)


async def test_bearer_takes_priority_over_cookie_and_verifies_sha256_key() -> None:
    bearer_jwt = mint_hs256_jwt(sub="20235768", role="ROLE_STUDENT", student_code="20235768", ver=2)
    cookie_jwt = mint_hs256_jwt(
        sub="staff_d9",
        role="ROLE_STAFF",
        counter_code="D9-T1",
        student_code=None,
        ver=1,
    )

    req = _make_request(
        headers=[
            (b"authorization", f"Bearer {bearer_jwt}".encode("ascii")),
            (b"cookie", f"HUST_POWER_SESSION={cookie_jwt}".encode("ascii")),
        ]
    )

    async def fake_lookup(username: str):
        assert username == "20235768"
        return {
            "id": 10,
            "username": "20235768",
            "role": "ROLE_STUDENT",
            "display_name": "Student",
            "student_code": "20235768",
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 2,
        }

    principal = await verify_request_principal(
        req,
        user_lookup=fake_lookup,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert principal.role == "ROLE_STUDENT"
    assert principal.username == "20235768"
    assert principal.auth_source == "bearer"


async def test_revoked_token_version_and_invalid_token_raise_401() -> None:
    stale_jwt = mint_hs256_jwt(sub="20235768", role="ROLE_STUDENT", ver=1)
    req = _make_request(headers=[(b"authorization", f"Bearer {stale_jwt}".encode("ascii"))])

    async def fake_lookup(_username: str):
        return {
            "id": 10,
            "username": "20235768",
            "role": "ROLE_STUDENT",
            "display_name": "Student",
            "student_code": "20235768",
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 2,
        }

    try:
        await verify_request_principal(
            req,
            user_lookup=fake_lookup,
            auth_secret=TEST_AUTH_SECRET,
            jwt_issuer=TEST_JWT_ISSUER,
        )
        raise AssertionError("Expected 401 ApiProblemError")
    except ApiProblemError as exc:
        assert exc.status_code == 401
        assert exc.code == "UNAUTHORIZED_STAFF"


async def test_absent_token_returns_anonymous() -> None:
    req = _make_request()
    principal = await verify_request_principal(
        req,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert principal.role == "ANONYMOUS"
    assert principal.is_authenticated is False


async def test_student_session_jwt_always_rejected_401(monkeypatch) -> None:
    from app.core.security import settings as security_settings

    ephemeral_jwt = mint_hs256_jwt(
        sub="20239991",
        role="ROLE_STUDENT",
        student_code="20239991",
        am="student_session",
    )
    account_jwt = mint_hs256_jwt(
        sub="20239991",
        role="ROLE_STUDENT",
        student_code="20239991",
        am="account",
    )

    async def no_db_user(_username: str):
        return None

    async def existing_db_user(username: str):
        return {
            "id": 91,
            "username": username,
            "role": "ROLE_STUDENT",
            "display_name": "Student",
            "student_code": username,
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 1,
        }

    req_ephemeral = _make_request(headers=[(b"authorization", f"Bearer {ephemeral_jwt}".encode("ascii"))])
    for demo_flag in (True, False):
        monkeypatch.setattr(security_settings, "HUST_POWER_DEMO_SEED_AUTH_ENABLED", demo_flag)
        for lookup_fn in (no_db_user, existing_db_user):
            try:
                await verify_request_principal(
                    req_ephemeral,
                    user_lookup=lookup_fn,
                    auth_secret=TEST_AUTH_SECRET,
                    jwt_issuer=TEST_JWT_ISSUER,
                )
                raise AssertionError(
                    f"Expected 401 for am=student_session when demo_seed_auth_enabled={demo_flag}"
                )
            except ApiProblemError as exc:
                assert exc.status_code == 401
                assert exc.code == "UNAUTHORIZED_STAFF"

    req_account = _make_request(headers=[(b"authorization", f"Bearer {account_jwt}".encode("ascii"))])
    try:
        await verify_request_principal(
            req_account,
            user_lookup=no_db_user,
            auth_secret=TEST_AUTH_SECRET,
            jwt_issuer=TEST_JWT_ISSUER,
        )
        raise AssertionError("Expected 401 for missing account row when am=account")
    except ApiProblemError as exc:
        assert exc.status_code == 401
        assert exc.code == "UNAUTHORIZED_STAFF"

    principal = await verify_request_principal(
        req_account,
        user_lookup=existing_db_user,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert principal.role == "ROLE_STUDENT"
    assert principal.student_code == "20239991"


async def test_rbac_tool_isolation_blocks_staff_from_student_self_service(
    staff_principal: AiPrincipal,
) -> None:
    assert ROLE_TOOL_ALLOWLIST["ANONYMOUS"] == PUBLIC_READ_TOOLS
    assert not (ROLE_TOOL_ALLOWLIST["ROLE_STAFF"] & STUDENT_MUTATION_TOOLS)
    assert not (ROLE_TOOL_ALLOWLIST["ROLE_STUDENT"] & ADMIN_MUTATION_TOOLS)

    scoped_staff = resolve_scoped_tools(role="ROLE_STAFF", query="giữ chỗ pin 100W")
    scoped_names = {t["function"]["name"] for t in scoped_staff}
    assert "create_hold_5m" not in scoped_names
    assert "check_in_desk" not in scoped_names

    outcome = await execute_tool_call(
        tool_name="create_hold_5m",
        args={"counterId": 1},
        principal=staff_principal,
        language="vi",
        student_auto_tools_enabled=True,
    )
    assert outcome.is_error is True
    assert outcome.output["code"] == "FORBIDDEN_TOOL_SCOPE"


async def test_must_set_password_blocks_student_mutation() -> None:
    locked_student = AiPrincipal(
        user_id=12,
        username="20245123",
        role="ROLE_STUDENT",
        student_code="20245123",
        must_set_password=True,
        raw_token="jwt",
        auth_source="bearer",
    )
    outcome = await execute_tool_call(
        tool_name="create_hold_5m",
        args={"counterId": 1},
        principal=locked_student,
        language="vi",
        student_auto_tools_enabled=True,
    )
    assert outcome.is_error is True
    assert outcome.output["code"] == "FORBIDDEN_STUDENT_SCOPE"


async def test_rate_limiter_enforces_per_role_rpm_and_retry_after() -> None:
    now = 100.0
    limiter = RoleRateLimiter(clock=lambda: now)
    anon = AiPrincipal(user_id=None, username="anonymous", role="ANONYMOUS")

    d1 = await limiter.check(
        principal=anon, client_ip="10.0.0.5", rpm_anonymous=2, rpm_student=40, rpm_staff=80
    )
    d2 = await limiter.check(
        principal=anon, client_ip="10.0.0.5", rpm_anonymous=2, rpm_student=40, rpm_staff=80
    )
    d3 = await limiter.check(
        principal=anon, client_ip="10.0.0.5", rpm_anonymous=2, rpm_student=40, rpm_staff=80
    )

    assert d1.allowed is True and d1.remaining == 1
    assert d2.allowed is True and d2.remaining == 0
    assert d3.allowed is False and d3.retry_after_seconds == 60


async def test_basic_auth_header_falls_back_to_session_cookie_or_anonymous() -> None:
    cookie_jwt = mint_hs256_jwt(sub="20235768", role="ROLE_STUDENT", student_code="20235768", ver=1)

    async def fake_lookup(username: str):
        assert username == "20235768"
        return {
            "id": 10,
            "username": "20235768",
            "role": "ROLE_STUDENT",
            "display_name": "Student",
            "student_code": "20235768",
            "counter_code": None,
            "enabled": True,
            "must_set_password": False,
            "token_version": 1,
        }

    req_basic_with_cookie = _make_request(
        headers=[
            (b"authorization", b"Basic dXNlcjpwYXNz"),
            (b"cookie", f"HUST_POWER_SESSION={cookie_jwt}".encode("ascii")),
        ]
    )
    principal = await verify_request_principal(
        req_basic_with_cookie,
        user_lookup=fake_lookup,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert principal.role == "ROLE_STUDENT"
    assert principal.username == "20235768"
    assert principal.auth_source == "cookie"

    req_basic_no_cookie = _make_request(headers=[(b"authorization", b"Basic dXNlcjpwYXNz")])
    anon_principal = await verify_request_principal(
        req_basic_no_cookie,
        user_lookup=fake_lookup,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert anon_principal.role == "ANONYMOUS"
    assert anon_principal.is_authenticated is False

    for empty_bearer in (b"Bearer ", b"Bearer"):
        req_empty_bearer = _make_request(
            headers=[
                (b"authorization", empty_bearer),
                (b"cookie", f"HUST_POWER_SESSION={cookie_jwt}".encode("ascii")),
            ]
        )
        try:
            await verify_request_principal(
                req_empty_bearer,
                user_lookup=fake_lookup,
                auth_secret=TEST_AUTH_SECRET,
                jwt_issuer=TEST_JWT_ISSUER,
            )
            raise AssertionError("Expected 401 for empty Bearer token")
        except ApiProblemError as exc:
            assert exc.status_code == 401
            assert exc.code == "UNAUTHORIZED_STAFF"


async def test_confirm_endpoint_cross_role_matrix_returns_403(
    monkeypatch,
    student_principal: AiPrincipal,
    staff_principal: AiPrincipal,
    admin_principal: AiPrincipal,
) -> None:
    monkeypatch.setattr(
        "app.services.conversation_service.settings.HUST_POWER_AUTH_SECRET",
        "test-secret-32-chars-minimum-len",
    )
    now = datetime(2026, 12, 3, 8, 15, 0, tzinfo=UTC)
    real_conv_svc = ConversationService(now_fn=lambda: now)
    row_state: dict[str, Any] = {}

    class FakeCursor:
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
            else:
                self._next = None

        async def fetchone(self):
            return self._next

    @asynccontextmanager
    async def fake_db():
        yield FakeCursor()

    class StubCfg:
        async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
            return AiConfigView(student_auto_tools_enabled=True)

    monkeypatch.setattr("app.services.conversation_service.get_db_dict_cursor", fake_db)
    monkeypatch.setattr(chat_router, "conversation_service", real_conv_svc)
    monkeypatch.setattr(chat_router, "config_service", StubCfg())

    conv_id = "11111111-1111-1111-1111-111111111111"
    cross_role_cases = [
        (student_principal, "staff_checkout", {"studentCodeOrQr": "20235768", "counterId": 1}),
        (student_principal, "triage_admin_report", {"reportId": 1, "status": "RESOLVED"}),
        (staff_principal, "create_hold_5m", {"counterId": 1}),
        (staff_principal, "toggle_admin_building", {"buildingCode": "D9", "powerLinkEnabled": False}),
        (admin_principal, "create_hold_5m", {"counterId": 1}),
        (admin_principal, "staff_checkout", {"studentCodeOrQr": "20235768", "counterId": 1}),
    ]

    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            # Anonymous confirm -> 401
            app.dependency_overrides[chat_router.get_principal_dep] = lambda: ANONYMOUS_PRINCIPAL
            r_anon = await client.post("/api/v1/ai/actions/confirm", json={"actionId": "any-id"})
            assert r_anon.status_code == 401
            assert r_anon.json()["code"] == "UNAUTHORIZED_STAFF"

            # Cross-role tool scope mismatch (even when pending record matches caller identity) -> 403
            for caller, forbidden_tool, params in cross_role_cases:
                rec = build_pending_action_record(
                    conversation_id=conv_id,
                    principal=caller,
                    tool=forbidden_tool,
                    params=params,
                    summary="Cross-role test",
                    ttl_seconds=300,
                    now=now,
                )
                row_state.clear()
                row_state.update(
                    {
                        "id": 77,
                        "conversation_id": conv_id,
                        "conv_username": caller.username,
                        "pending_action": rec,
                    }
                )
                app.dependency_overrides[chat_router.get_principal_dep] = lambda p=caller: p
                resp = await client.post("/api/v1/ai/actions/confirm", json={"actionId": rec["actionId"]})
                assert resp.status_code == 403, (
                    f"{caller.role} -> {forbidden_tool} returned {resp.status_code}"
                )
                assert resp.json()["code"] == "FORBIDDEN_STUDENT_SCOPE"
                assert row_state["pending_action"]["status"] == "PENDING"
    finally:
        app.dependency_overrides.clear()


async def test_execute_confirmed_action_defense_in_depth(
    monkeypatch,
    student_principal: AiPrincipal,
    staff_principal: AiPrincipal,
    admin_principal: AiPrincipal,
) -> None:
    class SpyBackend:
        def __init__(self) -> None:
            self.calls: list[str] = []

        async def create_hold(self, *args, **kwargs):
            self.calls.append("create_hold")
            return {"holdId": 1, "pickupCode": "PL-1", "counterCode": "D9-T1", "status": "HELD"}

        async def staff_restock(self, *args, **kwargs):
            self.calls.append("staff_restock")
            return {"counterId": 1, "availableBatteries": 8}

        async def patch_admin_building(self, *args, **kwargs):
            self.calls.append("patch_admin_building")
            return {"buildingCode": "D9", "powerLinkEnabled": True}

    spy = SpyBackend()

    # 1. Anonymous caller -> 401
    try:
        await execute_confirmed_action(
            tool_name="create_hold_5m",
            params={"counterId": 1},
            principal=ANONYMOUS_PRINCIPAL,
            language="vi",
            client=spy,  # type: ignore[arg-type]
        )
        raise AssertionError("Expected 401 for anonymous caller")
    except ApiProblemError as exc:
        assert exc.status_code == 401
        assert exc.code == "UNAUTHORIZED_STAFF"

    # 2. Cross-role direct calls -> 403
    for caller, tool_name, params in (
        (staff_principal, "create_hold_5m", {"counterId": 1}),
        (staff_principal, "triage_admin_report", {"reportId": 1, "status": "RESOLVED"}),
        (admin_principal, "staff_checkout", {"studentCodeOrQr": "20235768", "counterId": 1}),
        (admin_principal, "create_hold_5m", {"counterId": 1}),
        (student_principal, "staff_checkout", {"studentCodeOrQr": "20235768", "counterId": 1}),
        (student_principal, "toggle_admin_building", {"buildingCode": "D9", "powerLinkEnabled": True}),
    ):
        try:
            await execute_confirmed_action(
                tool_name=tool_name,
                params=params,
                principal=caller,
                language="en",
                client=spy,  # type: ignore[arg-type]
            )
            raise AssertionError(f"Expected 403 for {caller.role} -> {tool_name}")
        except ApiProblemError as exc:
            assert exc.status_code == 403
            assert exc.code == "FORBIDDEN_STUDENT_SCOPE"

    # 3. must_set_password=True blocks all 6 student mutation tools
    locked_student = AiPrincipal(
        user_id=student_principal.user_id,
        username=student_principal.username,
        role="ROLE_STUDENT",
        student_code=student_principal.student_code,
        must_set_password=True,
        raw_token=student_principal.raw_token,
        auth_source="bearer",
    )
    student_payloads: dict[str, dict[str, Any]] = {
        "create_hold_5m": {"counterId": 1},
        "check_in_desk": {"deskId": 12, "portCount": 1},
        "extend_loan": {"loanId": 88, "extendMinutes": 30},
        "cancel_hold": {"holdId": 77},
        "leave_desk": {"deskId": 12},
        "report_desk_issue": {"deskId": 12, "reportedStatus": "MAINTENANCE"},
    }
    for tool_name in sorted(STUDENT_MUTATION_TOOLS):
        try:
            await execute_confirmed_action(
                tool_name=tool_name,
                params=student_payloads[tool_name],
                principal=locked_student,
                language="vi",
                student_auto_tools_enabled=True,
                client=spy,  # type: ignore[arg-type]
            )
            raise AssertionError(f"Expected 403 for must_set_password on {tool_name}")
        except ApiProblemError as exc:
            assert exc.status_code == 403
            assert exc.code == "FORBIDDEN_STUDENT_SCOPE"

    # 4. student_auto_tools_enabled=False (explicit & None fallback) blocks all 6 student tools
    class DisabledCfg:
        async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
            return AiConfigView(student_auto_tools_enabled=False)

    monkeypatch.setattr("app.agent.tools.config_service", DisabledCfg())
    for flag_arg in (False, None):
        for tool_name in sorted(STUDENT_MUTATION_TOOLS):
            try:
                await execute_confirmed_action(
                    tool_name=tool_name,
                    params=student_payloads[tool_name],
                    principal=student_principal,
                    language="vi",
                    student_auto_tools_enabled=flag_arg,
                    client=spy,  # type: ignore[arg-type]
                )
                raise AssertionError(f"Expected 403 for {tool_name} with flag={flag_arg}")
            except ApiProblemError as exc:
                assert exc.status_code == 403
                assert exc.code == "FORBIDDEN_STUDENT_SCOPE"

    assert spy.calls == []

    # 5. Staff & Admin tools still execute normally when student_auto_tools_enabled=False
    _, _, _, staff_msg = await execute_confirmed_action(
        tool_name="staff_restock",
        params={"counterId": 1, "addedBatteries": 2},
        principal=staff_principal,
        language="en",
        student_auto_tools_enabled=False,
        client=spy,  # type: ignore[arg-type]
    )
    assert "restocked" in staff_msg.lower()

    _, _, _, admin_msg = await execute_confirmed_action(
        tool_name="toggle_admin_building",
        params={"buildingCode": "D9", "powerLinkEnabled": True},
        principal=admin_principal,
        language="en",
        student_auto_tools_enabled=False,
        client=spy,  # type: ignore[arg-type]
    )
    assert "updated" in admin_msg.lower()
    assert spy.calls == ["staff_restock", "patch_admin_building"]


async def test_standard_jwt_and_rejected_student_session_over_http_context(monkeypatch) -> None:
    from app.core.security import settings as security_settings

    ephemeral_jwt = mint_hs256_jwt(
        sub="20299988",
        role="ROLE_STUDENT",
        student_code="20299988",
        am="student_session",
    )
    google_jwt = mint_hs256_jwt(
        sub="G_abc123",
        role="ROLE_STUDENT",
        student_code=None,
        am="google",
    )

    async def fake_lookup(username: str):
        if username == "G_abc123":
            return {
                "id": 42,
                "username": "G_abc123",
                "role": "ROLE_STUDENT",
                "display_name": "Google User",
                "student_code": None,
                "counter_code": None,
                "enabled": True,
                "must_set_password": False,
                "token_version": 1,
            }
        return None

    monkeypatch.setattr(security_settings, "HUST_POWER_DEMO_SEED_AUTH_ENABLED", True)
    req_ephemeral = _make_request(headers=[(b"authorization", f"Bearer {ephemeral_jwt}".encode("ascii"))])
    try:
        await verify_request_principal(
            req_ephemeral,
            user_lookup=fake_lookup,
            auth_secret=TEST_AUTH_SECRET,
            jwt_issuer=TEST_JWT_ISSUER,
        )
        raise AssertionError("Expected 401 for am=student_session even when demo mode is enabled")
    except ApiProblemError as exc:
        assert exc.status_code == 401
        assert exc.code == "UNAUTHORIZED_STAFF"

    req_google = _make_request(headers=[(b"authorization", f"Bearer {google_jwt}".encode("ascii"))])
    principal = await verify_request_principal(
        req_google,
        user_lookup=fake_lookup,
        auth_secret=TEST_AUTH_SECRET,
        jwt_issuer=TEST_JWT_ISSUER,
    )
    assert principal.role == "ROLE_STUDENT"
    assert principal.user_id == 42
    assert principal.username == "G_abc123"


async def test_chat_endpoint_and_orchestrator_reject_unauthenticated_even_when_guest_flag_true(
    monkeypatch,
) -> None:
    class StubCfg:
        async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
            return AiConfigView(guest_chat_enabled=True)

    class FailingConvSvc:
        async def ensure_conversation(self, **_kwargs: Any) -> str:
            raise AssertionError("ensure_conversation must not be called for unauthenticated user")

    class SpyOrchestrator:
        called = False

        async def prepare_turn(self, **_kwargs: Any) -> Any:
            self.called = True
            raise AssertionError("prepare_turn must not be reached when router rejects anonymous caller")

        async def run_chat(self, **_kwargs: Any) -> dict[str, Any]:
            self.called = True
            raise AssertionError("run_chat must not be reached when router rejects anonymous caller")

    stub_cfg = StubCfg()
    spy_orch = SpyOrchestrator()
    monkeypatch.setattr(chat_router, "config_service", stub_cfg)
    runtime_state.set_orchestrator(spy_orch)  # type: ignore[arg-type]
    app.dependency_overrides.clear()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        for stream_flag in (False, True):
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "Cho mình hỏi ổ điện D9", "language": "vi", "stream": stream_flag},
            )
            assert resp.status_code == 401
            assert resp.headers["content-type"].startswith("application/problem+json")
            assert resp.json()["code"] == "UNAUTHORIZED_STAFF"

    assert spy_orch.called is False

    # Defense-in-depth inside AiOrchestrator.prepare_turn also rejects unauthenticated callers
    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(lambda _req: httpx.Response(500)))
    try:
        orch = AiOrchestrator(
            llm_router=LlmRouter(http_client=mock_http, groq_keys=[], openrouter_keys=[]),
            config_svc=stub_cfg,  # type: ignore[arg-type]
            conv_svc=FailingConvSvc(),  # type: ignore[arg-type]
        )
        try:
            await orch.prepare_turn(
                principal=ANONYMOUS_PRINCIPAL,
                message="Hello",
                conversation_id=None,
                language="en",
                ui_context=None,
            )
            raise AssertionError("Expected 401 UNAUTHORIZED_STAFF from prepare_turn")
        except ApiProblemError as exc:
            assert exc.status_code == 401
            assert exc.code == "UNAUTHORIZED_STAFF"
    finally:
        await mock_http.aclose()


async def test_guest_chat_defaults_to_false_and_admin_config_remains_compatible(
    monkeypatch,
    admin_principal: AiPrincipal,
) -> None:
    assert AiConfigView().guest_chat_enabled is False
    assert ConfigService.default_config().guest_chat_enabled is False

    class StubAdminCfg:
        def __init__(self) -> None:
            self.cfg = ConfigService.default_config()

        async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
            return self.cfg

        async def update_config(self, patch: AiConfigUpdateRequest, *, updated_by: str) -> AiConfigView:
            data = self.cfg.model_dump()
            for key, value in patch.model_dump(exclude_unset=True).items():
                if value is not None or key == "custom_system_notes":
                    data[key] = value
            data["updated_by"] = updated_by
            self.cfg = AiConfigView.model_validate(data)
            return self.cfg

    stub_admin_cfg = StubAdminCfg()
    monkeypatch.setattr(admin_router, "config_service", stub_admin_cfg)
    app.dependency_overrides[admin_router.require_admin] = lambda: admin_principal

    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_get = await client.get("/api/v1/ai/admin/config")
            assert r_get.status_code == 200
            assert r_get.json()["guestChatEnabled"] is False

            r_put_true = await client.put("/api/v1/ai/admin/config", json={"guestChatEnabled": True})
            assert r_put_true.status_code == 200
            assert r_put_true.json()["guestChatEnabled"] is True

            r_put_false = await client.put("/api/v1/ai/admin/config", json={"guestChatEnabled": False})
            assert r_put_false.status_code == 200
            assert r_put_false.json()["guestChatEnabled"] is False
    finally:
        app.dependency_overrides.clear()


async def test_rate_limiter_evicts_oldest_when_at_capacity_and_get_client_ip_checks_proxy() -> None:
    from app.core.security import get_client_ip

    now = 200.0
    limiter = RoleRateLimiter(clock=lambda: now)
    limiter.MAX_TRACKED_KEYS = 3  # type: ignore[misc]
    anon = AiPrincipal(user_id=None, username="anonymous", role="ANONYMOUS")

    for ip in ("10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"):
        decision = await limiter.check(
            principal=anon, client_ip=ip, rpm_anonymous=5, rpm_student=40, rpm_staff=80
        )
        assert decision.allowed is True

    assert len(limiter._buckets) == 3
    assert "anon:10.0.0.1" not in limiter._buckets
    assert "anon:10.0.0.4" in limiter._buckets

    # Untrusted public peer IP must NOT be allowed to spoof X-Real-IP or X-Forwarded-For.
    untrusted_req = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/ai/chat",
            "headers": [
                (b"x-real-ip", b"1.2.3.4"),
                (b"x-forwarded-for", b"5.6.7.8"),
            ],
            "client": ("203.0.113.99", 44321),
        }
    )
    assert get_client_ip(untrusted_req) == "203.0.113.99"

    # Trusted internal Docker/Nginx proxy peer IP honors X-Real-IP.
    trusted_req = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/ai/chat",
            "headers": [
                (b"x-real-ip", b"198.51.100.42"),
            ],
            "client": ("172.18.0.5", 44321),
        }
    )
    assert get_client_ip(trusted_req) == "198.51.100.42"


async def test_owasp_security_headers_allow_same_origin_camera(monkeypatch) -> None:
    from app.routers import health as health_router

    async def _always_up() -> bool:
        return True

    monkeypatch.setattr(health_router.db_manager, "ping", _always_up)

    transport = httpx.ASGITransport(app=app)
    app.dependency_overrides.clear()
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp_hist = await client.get("/api/v1/ai/history")
        resp_chat = await client.post("/api/v1/ai/chat", json={"message": "hello"})
        resp_confirm = await client.post("/api/v1/ai/actions/confirm", json={"actionId": "act-1"})
        resp_health = await client.get("/api/v1/ai/health")

    for resp in (resp_hist, resp_chat, resp_confirm):
        assert resp.status_code == 401
        assert resp.headers.get("x-content-type-options") == "nosniff"
        assert resp.headers.get("x-frame-options") == "DENY"
        assert resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
        assert resp.headers.get("permissions-policy") == "camera=(self), microphone=(), geolocation=()"
        assert resp.headers.get("content-security-policy") == "default-src 'none'; frame-ancestors 'none'"
        assert "no-store" in (resp.headers.get("cache-control") or "")

    assert resp_health.status_code == 200
    assert resp_health.headers.get("content-security-policy") == "default-src 'none'; frame-ancestors 'none'"
    health_json = resp_health.json()
    assert set(health_json.keys()) == {"status", "service", "timestamp"}
    assert health_json["status"] == "UP"
    assert health_json["service"] == "ai-service"
    health_text = resp_health.text
    for forbidden_key in (
        "providers",
        "model",
        "configuredKeys",
        "totalKeys",
        "database",
        "backend",
        "keyMask",
        "gsk_",
    ):
        assert forbidden_key not in health_text


async def test_health_strips_telemetry_and_router_status_requires_admin(monkeypatch) -> None:
    from app.routers import health as health_router

    db_up = True

    async def _ping() -> bool:
        return db_up

    monkeypatch.setattr(health_router.db_manager, "ping", _ping)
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

    async def fake_fetch(username: str) -> dict[str, Any] | None:
        return accounts.get(username)

    monkeypatch.setattr("app.core.security.fetch_app_user_by_username", fake_fetch)
    monkeypatch.setattr(
        admin_router,
        "config_service",
        type("CfgStub", (), {"get_config": lambda _s, force_refresh=False: _async_val(AiConfigView())})(),
    )
    runtime_state.set_llm_router(
        LlmRouter(groq_keys=["gsk_test_1234567890"], openrouter_keys=["sk-or-v1-abcdefghij1234"])
    )
    app.dependency_overrides.clear()

    stu_jwt = mint_hs256_jwt(sub="20235768", role="ROLE_STUDENT", student_code="20235768", ver=1)
    staff_jwt = mint_hs256_jwt(
        sub="staff_d9", role="ROLE_STAFF", counter_code="D9-T1", student_code=None, ver=1
    )
    admin_jwt = mint_hs256_jwt(sub="admin_hust", role="ROLE_ADMIN", student_code=None, ver=1)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        r_up = await client.get("/api/v1/ai/health")
        assert r_up.status_code == 200
        assert set(r_up.json().keys()) == {"status", "service", "timestamp"}
        assert r_up.json()["status"] == "UP"

        db_up = False
        r_down = await client.get("/api/v1/ai/health")
        assert r_down.status_code == 503
        assert set(r_down.json().keys()) == {"status", "service", "timestamp"}
        assert r_down.json()["status"] == "DOWN"

        assert (await client.get("/api/v1/ai/admin/router-status")).status_code == 401
        assert (
            await client.get("/api/v1/ai/admin/router-status", headers={"Authorization": f"Bearer {stu_jwt}"})
        ).status_code == 403
        assert (
            await client.get(
                "/api/v1/ai/admin/router-status", headers={"Authorization": f"Bearer {staff_jwt}"}
            )
        ).status_code == 403

        r_admin = await client.get(
            "/api/v1/ai/admin/router-status",
            headers={"Authorization": f"Bearer {admin_jwt}"},
        )
        assert r_admin.status_code == 200
        assert "providers" in r_admin.json()
        assert "keys" in r_admin.json()


async def _async_val(val: Any) -> Any:
    return val


def test_localized_errors_include_r14_b4_codes_and_service_unavailable() -> None:
    from app.core.errors import _MESSAGES, localized_error_text

    required_codes = (
        "FORBIDDEN_WALK_IN_DISABLED",
        "CONFLICT_WRONG_COUNTER",
        "FORBIDDEN_COUNTER_SCOPE",
        "SERVICE_UNAVAILABLE",
    )
    for code in required_codes:
        assert code in _MESSAGES, f"Missing error code in _MESSAGES: {code}"
        for lang in ("vi", "en", "ja"):
            assert lang in _MESSAGES[code], f"Missing lang={lang} for {code}"
            title, detail = localized_error_text(code, lang, "FALLBACK_T", "FALLBACK_D")
            assert title and title != "FALLBACK_T"
            assert detail and detail != "FALLBACK_D"


async def test_empty_auth_secret_returns_503_service_unavailable_localized(monkeypatch) -> None:
    sample_jwt = mint_hs256_jwt(sub="admin_hust", role="ROLE_ADMIN", student_code=None, ver=1)

    for blank_secret in ("", "   "):
        for lang, expected_title_substr in (
            ("vi", "tạm thời"),
            ("en", "unavailable"),
            ("ja", "利用不可"),
        ):
            req = _make_request(
                headers=[
                    (b"authorization", f"Bearer {sample_jwt}".encode("ascii")),
                    (b"accept-language", lang.encode("ascii")),
                ]
            )
            try:
                await verify_request_principal(
                    req,
                    auth_secret=blank_secret,
                    jwt_issuer=TEST_JWT_ISSUER,
                )
                raise AssertionError(f"Expected 503 SERVICE_UNAVAILABLE for blank secret ({lang})")
            except ApiProblemError as exc:
                assert exc.status_code == 503
                assert exc.code == "SERVICE_UNAVAILABLE"
                assert "HUST_POWER_AUTH_SECRET" in exc.detail
                assert expected_title_substr in exc.title.lower()

    # Over ASGI HTTP route, empty HUST_POWER_AUTH_SECRET with Bearer JWT returns 503 (never 401)
    monkeypatch.setattr("app.core.security.settings.HUST_POWER_AUTH_SECRET", "")
    app.dependency_overrides.clear()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp_admin = await client.get(
            "/api/v1/ai/admin/config",
            headers={"Authorization": f"Bearer {sample_jwt}", "Accept-Language": "en"},
        )
        assert resp_admin.status_code == 503
        assert resp_admin.json()["code"] == "SERVICE_UNAVAILABLE"

        # Without a token, anonymous caller still receives 401 UNAUTHORIZED_STAFF
        resp_anon = await client.get("/api/v1/ai/admin/config")
        assert resp_anon.status_code == 401
        assert resp_anon.json()["code"] == "UNAUTHORIZED_STAFF"


async def test_student_session_jwt_rejected_401_over_http_routes(monkeypatch) -> None:
    monkeypatch.setattr("app.core.security.settings.HUST_POWER_AUTH_SECRET", TEST_AUTH_SECRET)
    monkeypatch.setattr("app.core.security.settings.HUST_POWER_JWT_ISSUER", TEST_JWT_ISSUER)
    ephemeral_jwt = mint_hs256_jwt(
        sub="20239991",
        role="ROLE_STUDENT",
        student_code="20239991",
        am="student_session",
    )
    app.dependency_overrides.clear()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/ai/chat",
            headers={"Authorization": f"Bearer {ephemeral_jwt}"},
            json={"message": "hello", "language": "vi", "stream": False},
        )
        assert resp.status_code == 401
        assert resp.json()["code"] == "UNAUTHORIZED_STAFF"

