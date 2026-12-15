"""Chat, SSE streaming, conversation history, and atomic pendingAction confirmation endpoints."""

import asyncio
import contextlib
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.agent import tools as agent_tools
from app.agent.cards import build_cards_for_confirmed_action
from app.agent.tools import (
    ALL_MUTATION_TOOLS,
    PUBLIC_READ_TOOLS,
    ROLE_TOOL_ALLOWLIST,
    STUDENT_MUTATION_TOOLS,
    execute_confirmed_action,
)
from app.core.errors import ApiProblemError, localized_error_text, resolve_request_language
from app.core.rate_limiter import rate_limiter
from app.core.security import AiPrincipal, get_client_ip, verify_request_principal
from app.services.backend_client import BackendApiError
from app.services.config_service import config_service
from app.services.conversation_service import conversation_service
from app.services.usage_service import record_usage_log
from app.state import runtime_state

router = APIRouter(prefix="/api/v1/ai", tags=["ai-chat"])


class ChatUiContext(BaseModel):
    currentRoute: str | None = Field(default=None, max_length=200)
    buildingCode: str | None = Field(default=None, max_length=16)
    roomCode: str | None = Field(default=None, max_length=32)

    @field_validator("currentRoute", "buildingCode", "roomCode")
    @classmethod
    def _reject_null_bytes(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        return value


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    conversationId: str | None = Field(default=None, max_length=64)
    language: Literal["vi", "en", "ja"] = "vi"
    stream: bool = False
    context: ChatUiContext | None = None

    @field_validator("message")
    @classmethod
    def _validate_message(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("message must not be blank")
        return cleaned

    @field_validator("conversationId")
    @classmethod
    def _validate_conversation_id(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        return value


class ConfirmActionRequest(BaseModel):
    actionId: str = Field(min_length=1, max_length=64)
    conversationId: str | None = Field(default=None, max_length=64)

    @field_validator("actionId", "conversationId")
    @classmethod
    def _validate_ids(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        return value


async def _enforce_rate_limit(
    request: Request,
    principal: AiPrincipal,
    language: str,
) -> int:
    cfg = await config_service.get_config()
    decision = await rate_limiter.check(
        principal=principal,
        client_ip=get_client_ip(request),
        rpm_anonymous=cfg.rate_limit_rpm_anonymous,
        rpm_student=cfg.rate_limit_rpm_student,
        rpm_staff=cfg.rate_limit_rpm_staff,
    )
    if not decision.allowed:
        await record_usage_log(
            conversation_id=None,
            user_id=principal.user_id,
            username=principal.username if principal.is_authenticated else None,
            user_role=principal.role,
            provider=cfg.primary_provider,
            model=cfg.active_primary_model,
            key_slot=None,
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
            rtk_chars_saved=0,
            latency_ms=0,
            tool_calls_count=0,
            status="RATE_LIMITED",
            error_code="RATE_LIMIT_EXCEEDED",
            failover_used=False,
            language=language,
        )
        title, detail = localized_error_text(
            "RATE_LIMIT_EXCEEDED",
            language,
            "Rate limit exceeded",
            "Too many AI requests. Please wait before retrying.",
        )
        raise ApiProblemError(
            status_code=429,
            code="RATE_LIMIT_EXCEEDED",
            title=title,
            detail=detail,
            slug="rate-limit-exceeded",
            headers={
                "Retry-After": str(decision.retry_after_seconds),
                "X-RateLimit-Remaining": "0",
            },
        )
    return decision.remaining


async def get_principal_dep(request: Request) -> AiPrincipal:
    return await verify_request_principal(request)


async def require_authenticated_principal(
    request: Request,
    principal: Annotated[AiPrincipal, Depends(get_principal_dep)],
) -> AiPrincipal:
    # Enforce authentication inside Depends() before FastAPI validates request bodies.
    if not principal.is_authenticated:
        lang = resolve_request_language(request)
        title, detail = localized_error_text(
            "UNAUTHORIZED_STAFF",
            lang,
            "Authentication required",
            "Sign in to use the HustPower AI assistant.",
        )
        raise ApiProblemError(401, "UNAUTHORIZED_STAFF", title, detail, slug="unauthorized-staff")
    return principal


@router.post("/chat")
async def chat_endpoint(
    body: ChatRequest,
    request: Request,
    response: Response,
    principal: Annotated[AiPrincipal, Depends(require_authenticated_principal)],
) -> Any:
    lang = resolve_request_language(request, body.language)
    remaining = await _enforce_rate_limit(request, principal, lang)
    ui_ctx = body.context.model_dump() if body.context else None
    orchestrator = runtime_state.get_orchestrator()

    if body.stream:
        prepared = await orchestrator.prepare_turn(
            principal=principal,
            message=body.message.strip(),
            conversation_id=body.conversationId,
            language=lang,
            ui_context=ui_ctx,
        )
        return StreamingResponse(
            orchestrator.run_chat_stream(
                principal=principal,
                message=body.message.strip(),
                conversation_id=body.conversationId,
                language=lang,
                ui_context=ui_ctx,
                prepared=prepared,
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
                "X-RateLimit-Remaining": str(remaining),
            },
        )

    result = await orchestrator.run_chat(
        principal=principal,
        message=body.message.strip(),
        conversation_id=body.conversationId,
        language=lang,
        ui_context=ui_ctx,
    )
    response.headers["X-RateLimit-Remaining"] = str(remaining)
    return result


@router.get("/history")
async def history_endpoint(
    request: Request,
    principal: Annotated[AiPrincipal, Depends(require_authenticated_principal)],
    conversationId: Annotated[str | None, Query(max_length=64)] = None,
) -> dict[str, Any]:
    lang = resolve_request_language(request)
    return await conversation_service.get_history(
        principal=principal,
        conversation_id=conversationId,
        lang=lang,
    )


@router.post("/actions/confirm")
async def confirm_action_endpoint(
    body: ConfirmActionRequest,
    request: Request,
    principal: Annotated[AiPrincipal, Depends(require_authenticated_principal)],
) -> dict[str, Any]:
    lang = resolve_request_language(request)

    allowed_tools = ROLE_TOOL_ALLOWLIST.get(principal.role, PUBLIC_READ_TOOLS) & ALL_MUTATION_TOOLS
    student_auto_tools_enabled = True
    if principal.role == "ROLE_STUDENT":
        cfg = await config_service.get_config()
        student_auto_tools_enabled = cfg.student_auto_tools_enabled
        if not student_auto_tools_enabled or principal.must_set_password:
            allowed_tools = allowed_tools - STUDENT_MUTATION_TOOLS

    msg_id, conv_id, pending = await conversation_service.claim_pending_action(
        action_id=body.actionId,
        principal=principal,
        conversation_id=body.conversationId,
        lang=lang,
        allowed_tools=allowed_tools,
    )
    tool_name = str(pending["tool"])

    try:
        result, state_changed, links, message = await execute_confirmed_action(
            tool_name=tool_name,
            params=dict(pending.get("params") or {}),
            principal=principal,
            language=lang,
            student_auto_tools_enabled=student_auto_tools_enabled,
        )
    except BackendApiError as exc:
        await conversation_service.finalize_pending_action(message_id=msg_id, final_status="FAILED")
        raise ApiProblemError(
            status_code=exc.status_code,
            code=exc.code,
            title=exc.title,
            detail=exc.detail,
            suggested_alternatives=exc.suggested_alternatives,
            violations=exc.violations,
        ) from exc
    except asyncio.CancelledError:
        with contextlib.suppress(BaseException):
            await asyncio.shield(
                conversation_service.finalize_pending_action(message_id=msg_id, final_status="FAILED")
            )
        raise
    except Exception:
        await conversation_service.finalize_pending_action(message_id=msg_id, final_status="FAILED")
        raise

    await conversation_service.finalize_pending_action(message_id=msg_id, final_status="EXECUTED")

    counters: list[dict[str, Any]] | None = None
    if principal.role == "ROLE_STUDENT" and tool_name in ("create_hold_5m", "extend_loan"):
        list_counters_fn = getattr(agent_tools.backend_client, "list_counters", None)
        if callable(list_counters_fn):
            try:
                loaded_counters = await list_counters_fn(language=lang)
                if isinstance(loaded_counters, list):
                    counters = [c for c in loaded_counters if isinstance(c, dict)]
            except Exception:
                counters = None

    cards = build_cards_for_confirmed_action(
        principal=principal,
        tool_name=tool_name,
        result=result if isinstance(result, dict) else None,
        counters=counters,
        language=lang,
    )

    await conversation_service.append_message(
        conversation_id=conv_id,
        role="tool",
        content=message,
        tools_used=[tool_name],
        state_changed=state_changed,
        links=links,
        cards=cards,
    )

    return {
        "executed": True,
        "tool": tool_name,
        "result": result,
        "message": message,
        "stateChanged": state_changed,
        "links": links,
        "cards": cards,
    }
