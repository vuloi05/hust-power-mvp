"""Conversation persistence and restart-safe, atomic pendingAction management."""

import contextlib
import hashlib
import hmac
import json
import logging
import secrets
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from psycopg.types.json import Jsonb

from app.agent.cards import is_safe_ai_link, sanitize_cards_for_principal
from app.config import settings
from app.core.db import get_db_dict_cursor
from app.core.errors import ApiProblemError, localized_error_text
from app.core.security import AiPrincipal

logger = logging.getLogger("app.services.conversation_service")

_FALLBACK_HMAC_KEY = hashlib.sha256(secrets.token_bytes(32)).digest()


def _hmac_key_bytes() -> bytes:
    secret = settings.HUST_POWER_AUTH_SECRET
    if secret and secret.strip():
        return hashlib.sha256(secret.encode("utf-8")).digest()
    return _FALLBACK_HMAC_KEY


def sign_pending_action(
    *,
    action_id: str,
    conversation_id: str,
    username: str,
    user_role: str,
    tool: str,
    params: dict[str, Any],
    expires_at: str,
) -> str:
    canonical_params = json.dumps(params, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    canonical = f"{action_id}|{conversation_id}|{username}|{user_role}|{tool}|{canonical_params}|{expires_at}"
    return hmac.new(_hmac_key_bytes(), canonical.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_pending_action_hmac(pending: dict[str, Any]) -> bool:
    raw_params = pending.get("params")
    if not isinstance(raw_params, dict):
        return False
    expected = sign_pending_action(
        action_id=str(pending.get("actionId") or ""),
        conversation_id=str(pending.get("conversationId") or ""),
        username=str(pending.get("username") or ""),
        user_role=str(pending.get("userRole") or ""),
        tool=str(pending.get("tool") or ""),
        params=raw_params,
        expires_at=str(pending.get("expiresAt") or ""),
    )
    actual = str(pending.get("hmac") or "")
    return bool(actual) and hmac.compare_digest(expected, actual)


def public_pending_action_view(pending: dict[str, Any] | None) -> dict[str, Any] | None:
    if not pending:
        return None
    return {
        "actionId": pending.get("actionId"),
        "conversationId": pending.get("conversationId"),
        "tool": pending.get("tool"),
        "params": pending.get("params") or {},
        "summary": pending.get("summary") or "",
        "requiresConfirm": True,
        "riskLevel": pending.get("riskLevel") or "MEDIUM",
        "expiresAt": pending.get("expiresAt"),
        "status": pending.get("status") or "PENDING",
    }


def build_pending_action_record(
    *,
    conversation_id: str,
    principal: AiPrincipal,
    tool: str,
    params: dict[str, Any],
    summary: str,
    risk_level: str = "MEDIUM",
    ttl_seconds: int | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    current_time = now or datetime.now(UTC)
    ttl = ttl_seconds if ttl_seconds is not None else settings.PENDING_ACTION_TTL_SECONDS
    expires_at = (current_time + timedelta(seconds=max(30, ttl))).isoformat()
    action_id = str(uuid.uuid4())
    signature = sign_pending_action(
        action_id=action_id,
        conversation_id=conversation_id,
        username=principal.username,
        user_role=principal.role,
        tool=tool,
        params=params,
        expires_at=expires_at,
    )
    return {
        "actionId": action_id,
        "conversationId": conversation_id,
        "username": principal.username,
        "userRole": principal.role,
        "tool": tool,
        "params": params,
        "summary": summary,
        "riskLevel": risk_level,
        "status": "PENDING",
        "expiresAt": expires_at,
        "consumedAt": None,
        "hmac": signature,
    }


_CONV_UUID_NAMESPACE = uuid.UUID("7f1e8b40-2a6d-4c88-9b5a-3e9c1204f7a1")


def resolve_conversation_uuid(conversation_id: str) -> str:
    """Deterministically map any external conversationId (including non-UUID) to a UUID string."""
    cleaned = conversation_id.strip()
    try:
        return str(uuid.UUID(cleaned))
    except ValueError:
        return str(uuid.uuid5(_CONV_UUID_NAMESPACE, cleaned))


class ConversationService:
    """PostgreSQL persistence for ai_conversations, ai_messages, and atomic pending_action."""

    def __init__(self, now_fn: Callable[[], datetime] | None = None) -> None:
        self._now_fn: Callable[[], datetime] = now_fn or (lambda: datetime.now(UTC))

    @staticmethod
    def _resolve_conversation_ids(raw_id: str | None, lang: str) -> tuple[str, str]:
        """Return (external_conversation_id, db_uuid_str), deterministically mapping non-UUID IDs."""
        if raw_id is None or not raw_id.strip():
            generated = str(uuid.uuid4())
            return generated, generated
        cleaned = raw_id.strip()
        if "\x00" in cleaned or len(cleaned) > 64:
            title, detail = localized_error_text(
                "VALIDATION_ERROR",
                lang,
                "Validation error",
                "Invalid conversationId format.",
            )
            raise ApiProblemError(400, "VALIDATION_ERROR", title, detail, slug="validation-error")
        return cleaned, resolve_conversation_uuid(cleaned)

    async def ensure_conversation(
        self,
        *,
        conversation_id: str | None,
        principal: AiPrincipal,
        language: str,
        first_message: str,
    ) -> str:
        external_id, db_uuid = self._resolve_conversation_ids(conversation_id, language)
        safe_lang = language if language in ("vi", "en", "ja") else "vi"
        title_text = " ".join(first_message.split())[:120] or "HustPower AI"

        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                INSERT INTO ai_conversations (
                    id, user_id, username, user_role, title, language, message_count
                )
                VALUES (%s, %s, %s, %s, %s, %s, 0)
                ON CONFLICT (id) DO NOTHING
                """,
                (
                    db_uuid,
                    principal.user_id,
                    principal.username,
                    principal.role,
                    title_text,
                    safe_lang,
                ),
            )
            await cur.execute(
                "SELECT id, username, user_role FROM ai_conversations WHERE id = %s",
                (db_uuid,),
            )
            existing = await cur.fetchone()
            if not existing or not principal.is_authenticated or existing["username"] != principal.username:
                err_title, err_detail = localized_error_text(
                    "FORBIDDEN_STUDENT_SCOPE",
                    safe_lang,
                    "Forbidden",
                    "You do not have access to this conversation.",
                )
                raise ApiProblemError(
                    403,
                    "FORBIDDEN_STUDENT_SCOPE",
                    err_title,
                    err_detail,
                    slug="forbidden-student-scope",
                )
        return external_id

    async def load_recent_llm_messages(self, conversation_id: str, limit: int = 12) -> list[dict[str, str]]:
        _, db_uuid = self._resolve_conversation_ids(conversation_id, "vi")
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT role, content
                FROM ai_messages
                WHERE conversation_id = %s AND role IN ('user', 'assistant')
                ORDER BY created_at DESC, id DESC
                LIMIT %s
                """,
                (db_uuid, limit),
            )
            rows = await cur.fetchall()
        rows.reverse()
        return [{"role": str(r["role"]), "content": str(r["content"])} for r in rows]

    async def append_message(
        self,
        *,
        conversation_id: str,
        role: str,
        content: str,
        tools_used: list[str] | None = None,
        pending_action: dict[str, Any] | None = None,
        state_changed: list[str] | None = None,
        links: list[dict[str, str]] | None = None,
        cards: list[dict[str, Any]] | None = None,
        provider: str | None = None,
        model: str | None = None,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
        latency_ms: int = 0,
    ) -> int:
        _, db_uuid = self._resolve_conversation_ids(conversation_id, "vi")
        async with get_db_dict_cursor() as cur:
            conn = getattr(cur, "connection", None)
            tx_factory = getattr(conn, "transaction", None)
            tx_cm = tx_factory() if callable(tx_factory) else contextlib.nullcontext()
            async with tx_cm:
                await cur.execute(
                    """
                    INSERT INTO ai_messages (
                        conversation_id, role, content,
                        tools_used, pending_action, state_changed, links, cards,
                        provider, model, prompt_tokens, completion_tokens, latency_ms
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (
                        db_uuid,
                        role,
                        content,
                        Jsonb(tools_used or []),
                        Jsonb(pending_action) if pending_action is not None else None,
                        Jsonb(state_changed or []),
                        Jsonb(links or []),
                        Jsonb(cards or []),
                        provider,
                        model,
                        max(0, int(prompt_tokens)),
                        max(0, int(completion_tokens)),
                        max(0, int(latency_ms)),
                    ),
                )
                inserted = await cur.fetchone()
                await cur.execute(
                    """
                    UPDATE ai_conversations
                    SET message_count = message_count + 1, updated_at = NOW()
                    WHERE id = %s
                    """,
                    (db_uuid,),
                )
        return int(inserted["id"]) if inserted else 0

    async def get_history(
        self,
        *,
        principal: AiPrincipal,
        conversation_id: str | None,
        lang: str,
    ) -> dict[str, Any]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT id, title, user_role, language, message_count, created_at, updated_at
                FROM ai_conversations
                WHERE username = %s
                ORDER BY updated_at DESC
                LIMIT 20
                """,
                (principal.username,),
            )
            conv_rows = await cur.fetchall()

            conversations = [
                {
                    "conversationId": str(r["id"]),
                    "title": r["title"],
                    "userRole": r["user_role"],
                    "language": r["language"],
                    "messageCount": int(r["message_count"]),
                    "createdAt": r["created_at"].isoformat() if r.get("created_at") else None,
                    "updatedAt": r["updated_at"].isoformat() if r.get("updated_at") else None,
                }
                for r in conv_rows
            ]

            selected_conversation = None
            messages: list[dict[str, Any]] = []
            resolved_external_id = conversation_id or (
                conversations[0]["conversationId"] if conversations else ""
            )

            if conversation_id:
                external_id, conv_uuid = self._resolve_conversation_ids(conversation_id, lang)
                resolved_external_id = external_id
                await cur.execute(
                    """
                    SELECT id, username, title, user_role, language, message_count, created_at, updated_at
                    FROM ai_conversations
                    WHERE id = %s
                    """,
                    (conv_uuid,),
                )
                target = await cur.fetchone()
                if not target:
                    title, detail = localized_error_text(
                        "RESOURCE_NOT_FOUND",
                        lang,
                        "Resource not found",
                        "Conversation not found.",
                    )
                    raise ApiProblemError(404, "RESOURCE_NOT_FOUND", title, detail, slug="resource-not-found")

                if target["username"] != principal.username:
                    title, detail = localized_error_text(
                        "FORBIDDEN_STUDENT_SCOPE",
                        lang,
                        "Forbidden",
                        "You do not have permission to read this conversation.",
                    )
                    raise ApiProblemError(
                        403,
                        "FORBIDDEN_STUDENT_SCOPE",
                        title,
                        detail,
                        slug="forbidden-student-scope",
                    )

                selected_conversation = {
                    "conversationId": external_id,
                    "title": target["title"],
                    "userRole": target["user_role"],
                    "language": target["language"],
                    "messageCount": int(target["message_count"]),
                    "createdAt": target["created_at"].isoformat() if target.get("created_at") else None,
                    "updatedAt": target["updated_at"].isoformat() if target.get("updated_at") else None,
                }

                await cur.execute(
                    """
                    SELECT id, role, content, tools_used, pending_action, state_changed, links, cards,
                           provider, model, prompt_tokens, completion_tokens, latency_ms, created_at
                    FROM ai_messages
                    WHERE conversation_id = %s
                    ORDER BY created_at ASC, id ASC
                    LIMIT 100
                    """,
                    (conv_uuid,),
                )
                msg_rows = await cur.fetchall()
                messages = [
                    {
                        "id": int(m["id"]),
                        "role": m["role"],
                        "content": m["content"],
                        "toolsUsed": m["tools_used"] or [],
                        "pendingAction": public_pending_action_view(m["pending_action"]),
                        "stateChanged": m["state_changed"] or [],
                        "links": [
                            lk
                            for lk in (m["links"] or [])
                            if isinstance(lk, dict) and is_safe_ai_link(str(lk.get("to") or ""))
                        ],
                        "cards": sanitize_cards_for_principal(
                            m.get("cards"), principal=principal, language=lang
                        ),
                        "provider": m["provider"],
                        "model": m["model"],
                        "promptTokens": int(m["prompt_tokens"]),
                        "completionTokens": int(m["completion_tokens"]),
                        "latencyMs": int(m["latency_ms"]),
                        "createdAt": m["created_at"].isoformat() if m.get("created_at") else None,
                    }
                    for m in msg_rows
                ]

        return {
            "conversationId": resolved_external_id,
            "conversations": conversations,
            "conversation": selected_conversation,
            "messages": messages,
        }

    async def claim_pending_action(
        self,
        *,
        action_id: str,
        principal: AiPrincipal,
        conversation_id: str | None,
        lang: str,
        allowed_tools: frozenset[str],
    ) -> tuple[int, str, dict[str, Any]]:
        """Validate ownership, HMAC, TTL, role scope, and atomically claim single-use pendingAction."""
        clean_action_id = action_id.strip() if isinstance(action_id, str) else ""
        if not clean_action_id or "\x00" in clean_action_id:
            title, detail = localized_error_text(
                "VALIDATION_ERROR",
                lang,
                "Validation error",
                "Invalid actionId format.",
            )
            raise ApiProblemError(400, "VALIDATION_ERROR", title, detail, slug="validation-error")

        conv_uuid = (
            self._resolve_conversation_ids(conversation_id, lang)[1]
            if conversation_id and conversation_id.strip()
            else None
        )
        now = self._now_fn()

        async with get_db_dict_cursor() as cur:
            if conv_uuid:
                await cur.execute(
                    """
                    SELECT m.id, m.conversation_id, m.pending_action, c.username AS conv_username
                    FROM ai_messages m
                    JOIN ai_conversations c ON c.id = m.conversation_id
                    WHERE m.conversation_id = %s
                      AND m.pending_action->>'actionId' = %s
                    LIMIT 1
                    """,
                    (conv_uuid, clean_action_id),
                )
            else:
                await cur.execute(
                    """
                    SELECT m.id, m.conversation_id, m.pending_action, c.username AS conv_username
                    FROM ai_messages m
                    JOIN ai_conversations c ON c.id = m.conversation_id
                    WHERE m.pending_action->>'actionId' = %s
                    LIMIT 1
                    """,
                    (clean_action_id,),
                )
            row = await cur.fetchone()

            if not row or not isinstance(row.get("pending_action"), dict):
                title, detail = localized_error_text(
                    "RESOURCE_NOT_FOUND",
                    lang,
                    "Resource not found",
                    "Pending action was not found.",
                )
                raise ApiProblemError(404, "RESOURCE_NOT_FOUND", title, detail, slug="resource-not-found")

            pending: dict[str, Any] = row["pending_action"]
            msg_id = int(row["id"])
            resolved_conv_id = str(row["conversation_id"])
            conv_username = str(row["conv_username"])

            # Strict IDOR & role-binding check
            if (
                conv_username != principal.username
                or pending.get("username") != principal.username
                or pending.get("userRole") != principal.role
                or not verify_pending_action_hmac(pending)
            ):
                title, detail = localized_error_text(
                    "FORBIDDEN_STUDENT_SCOPE",
                    lang,
                    "Forbidden",
                    "You are not authorized to confirm this action.",
                )
                raise ApiProblemError(
                    403,
                    "FORBIDDEN_STUDENT_SCOPE",
                    title,
                    detail,
                    slug="forbidden-student-scope",
                )

            tool_name = str(pending.get("tool") or "")
            if tool_name not in allowed_tools:
                title, detail = localized_error_text(
                    "FORBIDDEN_STUDENT_SCOPE",
                    lang,
                    "Forbidden",
                    "Your current role cannot execute this tool.",
                )
                raise ApiProblemError(
                    403,
                    "FORBIDDEN_STUDENT_SCOPE",
                    title,
                    detail,
                    slug="forbidden-student-scope",
                )

            if pending.get("status") != "PENDING":
                title, detail = localized_error_text(
                    "INVALID_STATE_TRANSITION",
                    lang,
                    "Invalid state transition",
                    "This action has already been confirmed or cancelled.",
                )
                raise ApiProblemError(
                    409,
                    "INVALID_STATE_TRANSITION",
                    title,
                    detail,
                    slug="invalid-state-transition",
                )

            expires_raw = str(pending.get("expiresAt") or "")
            try:
                expires_dt = datetime.fromisoformat(expires_raw)
                if expires_dt.tzinfo is None:
                    expires_dt = expires_dt.replace(tzinfo=UTC)
            except ValueError:
                expires_dt = now - timedelta(seconds=1)

            if expires_dt <= now:
                await cur.execute(
                    """
                    UPDATE ai_messages
                    SET pending_action = jsonb_set(pending_action, '{status}', '"EXPIRED"'::jsonb)
                    WHERE id = %s AND pending_action->>'status' = 'PENDING'
                    """,
                    (msg_id,),
                )
                title, detail = localized_error_text(
                    "HOLD_EXPIRED",
                    lang,
                    "Action expired",
                    "This confirmation request has expired.",
                )
                raise ApiProblemError(409, "HOLD_EXPIRED", title, detail, slug="hold-expired")

            # Atomic single-use claim preventing concurrent replay / double-click race
            await cur.execute(
                """
                UPDATE ai_messages m
                SET pending_action = jsonb_set(m.pending_action, '{status}', '"EXECUTING"'::jsonb)
                FROM ai_conversations c
                WHERE m.id = %s
                  AND m.conversation_id = c.id
                  AND c.username = %s
                  AND m.pending_action->>'actionId' = %s
                  AND m.pending_action->>'username' = %s
                  AND m.pending_action->>'userRole' = %s
                  AND m.pending_action->>'status' = 'PENDING'
                  AND (m.pending_action->>'expiresAt')::timestamptz > %s
                RETURNING m.pending_action
                """,
                (
                    msg_id,
                    principal.username,
                    clean_action_id,
                    principal.username,
                    principal.role,
                    now,
                ),
            )
            claimed = await cur.fetchone()
            if not claimed:
                title, detail = localized_error_text(
                    "INVALID_STATE_TRANSITION",
                    lang,
                    "Invalid state transition",
                    "This action was already claimed by another request.",
                )
                raise ApiProblemError(
                    409,
                    "INVALID_STATE_TRANSITION",
                    title,
                    detail,
                    slug="invalid-state-transition",
                )

            return msg_id, resolved_conv_id, claimed["pending_action"]

    async def finalize_pending_action(self, *, message_id: int, final_status: str) -> None:
        now_iso = self._now_fn().isoformat()
        try:
            async with get_db_dict_cursor() as cur:
                await cur.execute(
                    """
                    UPDATE ai_messages
                    SET pending_action = jsonb_set(
                        jsonb_set(pending_action, '{status}', %s::jsonb),
                        '{consumedAt}',
                        %s::jsonb
                    )
                    WHERE id = %s
                    """,
                    (json.dumps(final_status), json.dumps(now_iso), message_id),
                )
        except Exception as exc:
            logger.warning("[ConversationService] Failed to finalize pending_action %d: %s", message_id, exc)


conversation_service = ConversationService()
