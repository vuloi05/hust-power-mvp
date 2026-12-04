"""AI usage telemetry logging and analytics queries (ai_usage_logs)."""

import asyncio
import logging
from typing import Any, Literal

from app.core.db import get_db_dict_cursor
from app.services.conversation_service import resolve_conversation_uuid

logger = logging.getLogger("app.services.usage_service")

UsageStatus = Literal["SUCCESS", "FAILOVER", "RATE_LIMITED", "ERROR"]
UsageRange = Literal["24h", "7d", "30d"]

_VALID_STATUSES = frozenset({"SUCCESS", "FAILOVER", "RATE_LIMITED", "ERROR"})
_VALID_ROLES = frozenset({"ANONYMOUS", "ROLE_STUDENT", "ROLE_STAFF", "ROLE_ADMIN"})
_VALID_LANGUAGES = frozenset({"vi", "en", "ja"})


async def record_usage_log(
    *,
    conversation_id: str | None,
    user_id: int | None,
    username: str | None,
    user_role: str,
    provider: str,
    model: str,
    key_slot: int | None,
    prompt_tokens: int,
    completion_tokens: int,
    total_tokens: int,
    rtk_chars_saved: int,
    latency_ms: int,
    tool_calls_count: int,
    status: str,
    error_code: str | None = None,
    failover_used: bool = False,
    language: str = "vi",
) -> None:
    safe_role = user_role if user_role in _VALID_ROLES else "ANONYMOUS"
    safe_status = status if status in _VALID_STATUSES else "ERROR"
    safe_lang = language if language in _VALID_LANGUAGES else "vi"
    safe_slot = key_slot if (key_slot is not None and key_slot >= 1) else None
    safe_prompt = max(0, int(prompt_tokens))
    safe_completion = max(0, int(completion_tokens))
    safe_total = max(0, int(total_tokens or (safe_prompt + safe_completion)))
    safe_rtk = max(0, int(rtk_chars_saved))
    safe_latency = max(0, int(latency_ms))
    safe_tools = max(0, int(tool_calls_count))
    resolved_conv_id: str | None = None
    if isinstance(conversation_id, str):
        cleaned_conv = conversation_id.replace("\x00", "").strip()
        if cleaned_conv:
            resolved_conv_id = resolve_conversation_uuid(cleaned_conv)

    try:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                INSERT INTO ai_usage_logs (
                    conversation_id, user_id, username, user_role,
                    provider, model, key_slot,
                    prompt_tokens, completion_tokens, total_tokens,
                    rtk_chars_saved, latency_ms, tool_calls_count,
                    status, error_code, failover_used, language
                )
                VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s, %s
                )
                """,
                (
                    resolved_conv_id,
                    user_id,
                    username[:64] if username else None,
                    safe_role,
                    (provider or "system")[:32],
                    (model or "none")[:120],
                    safe_slot,
                    safe_prompt,
                    safe_completion,
                    safe_total,
                    safe_rtk,
                    safe_latency,
                    safe_tools,
                    safe_status,
                    error_code[:64] if error_code else None,
                    bool(failover_used),
                    safe_lang,
                ),
            )
    except Exception as exc:
        logger.warning("[UsageService] Failed to insert ai_usage_logs row: %s", exc)


async def get_usage_analytics(range_key: UsageRange = "24h") -> dict[str, Any]:
    if range_key == "7d":
        interval_sql = "7 days"
        trunc_unit = "day"
    elif range_key == "30d":
        interval_sql = "30 days"
        trunc_unit = "day"
    else:
        range_key = "24h"
        interval_sql = "24 hours"
        trunc_unit = "hour"

    async def _fetch_summary() -> dict[str, Any]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT
                    COUNT(*)::int AS total_requests,
                    COUNT(*) FILTER (WHERE status = 'SUCCESS')::int AS success_count,
                    COUNT(*) FILTER (WHERE status = 'FAILOVER')::int AS failover_count,
                    COUNT(*) FILTER (WHERE status = 'RATE_LIMITED')::int AS rate_limited_count,
                    COUNT(*) FILTER (WHERE status = 'ERROR')::int AS error_count,
                    COALESCE(SUM(prompt_tokens), 0)::bigint AS total_prompt_tokens,
                    COALESCE(SUM(completion_tokens), 0)::bigint AS total_completion_tokens,
                    COALESCE(SUM(total_tokens), 0)::bigint AS total_tokens,
                    COALESCE(SUM(rtk_chars_saved), 0)::bigint AS total_rtk_chars_saved,
                    COALESCE(ROUND(AVG(latency_ms)), 0)::int AS avg_latency_ms
                FROM ai_usage_logs
                WHERE created_at >= NOW() - %s::interval
                """,
                (interval_sql,),
            )
            return await cur.fetchone() or {}

    async def _fetch_time_series() -> list[dict[str, Any]]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT
                    date_trunc(%s, created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS bucket_local,
                    COUNT(*)::int AS requests,
                    COALESCE(SUM(prompt_tokens), 0)::bigint AS prompt_tokens,
                    COALESCE(SUM(completion_tokens), 0)::bigint AS completion_tokens,
                    COALESCE(SUM(total_tokens), 0)::bigint AS total_tokens,
                    COALESCE(SUM(rtk_chars_saved), 0)::bigint AS rtk_chars_saved,
                    COUNT(*) FILTER (WHERE status IN ('ERROR', 'RATE_LIMITED'))::int AS error_count
                FROM ai_usage_logs
                WHERE created_at >= NOW() - %s::interval
                GROUP BY 1
                ORDER BY 1 ASC
                """,
                (trunc_unit, interval_sql),
            )
            return await cur.fetchall()

    async def _fetch_by_provider_model() -> list[dict[str, Any]]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT
                    provider,
                    model,
                    COUNT(*)::int AS requests,
                    COUNT(*) FILTER (WHERE status = 'SUCCESS')::int AS success_count,
                    COUNT(*) FILTER (WHERE status = 'FAILOVER')::int AS failover_count,
                    COUNT(*) FILTER (WHERE status IN ('ERROR', 'RATE_LIMITED'))::int AS error_count,
                    COALESCE(SUM(total_tokens), 0)::bigint AS total_tokens,
                    COALESCE(ROUND(AVG(latency_ms)), 0)::int AS avg_latency_ms
                FROM ai_usage_logs
                WHERE created_at >= NOW() - %s::interval
                GROUP BY provider, model
                ORDER BY total_tokens DESC, requests DESC
                """,
                (interval_sql,),
            )
            return await cur.fetchall()

    async def _fetch_by_role() -> list[dict[str, Any]]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT
                    user_role,
                    COUNT(*)::int AS requests,
                    COALESCE(SUM(total_tokens), 0)::bigint AS total_tokens,
                    COUNT(*) FILTER (WHERE status = 'RATE_LIMITED')::int AS rate_limited_count
                FROM ai_usage_logs
                WHERE created_at >= NOW() - %s::interval
                GROUP BY user_role
                ORDER BY requests DESC
                """,
                (interval_sql,),
            )
            return await cur.fetchall()

    async def _fetch_recent_logs() -> list[dict[str, Any]]:
        async with get_db_dict_cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, username, user_role, provider, model, key_slot,
                    prompt_tokens, completion_tokens, total_tokens,
                    rtk_chars_saved, latency_ms, tool_calls_count,
                    status, error_code, failover_used, language, created_at
                FROM ai_usage_logs
                WHERE created_at >= NOW() - %s::interval
                ORDER BY created_at DESC, id DESC
                LIMIT 30
                """,
                (interval_sql,),
            )
            return await cur.fetchall()

    summary_row, ts_rows, pm_rows, role_rows, recent_rows = await asyncio.gather(
        _fetch_summary(),
        _fetch_time_series(),
        _fetch_by_provider_model(),
        _fetch_by_role(),
        _fetch_recent_logs(),
    )

    return {
        "range": range_key,
        "summary": {
            "totalRequests": int(summary_row.get("total_requests") or 0),
            "successCount": int(summary_row.get("success_count") or 0),
            "failoverCount": int(summary_row.get("failover_count") or 0),
            "rateLimitedCount": int(summary_row.get("rate_limited_count") or 0),
            "errorCount": int(summary_row.get("error_count") or 0),
            "promptTokens": int(summary_row.get("total_prompt_tokens") or 0),
            "completionTokens": int(summary_row.get("total_completion_tokens") or 0),
            "totalPromptTokens": int(summary_row.get("total_prompt_tokens") or 0),
            "totalCompletionTokens": int(summary_row.get("total_completion_tokens") or 0),
            "totalTokens": int(summary_row.get("total_tokens") or 0),
            "totalRtkCharsSaved": int(summary_row.get("total_rtk_chars_saved") or 0),
            "avgLatencyMs": int(summary_row.get("avg_latency_ms") or 0),
        },
        "timeSeries": [
            {
                "bucket": r["bucket_local"].isoformat() if r.get("bucket_local") else "",
                "requests": int(r["requests"]),
                "tokens": int(r["total_tokens"]),
                "promptTokens": int(r["prompt_tokens"]),
                "completionTokens": int(r["completion_tokens"]),
                "totalTokens": int(r["total_tokens"]),
                "rtkCharsSaved": int(r["rtk_chars_saved"]),
                "errorCount": int(r["error_count"]),
            }
            for r in ts_rows
        ],
        "byProviderModel": [
            {
                "provider": r["provider"],
                "model": r["model"],
                "requests": int(r["requests"]),
                "successCount": int(r["success_count"]),
                "failoverCount": int(r["failover_count"]),
                "errorCount": int(r["error_count"]),
                "totalTokens": int(r["total_tokens"]),
                "avgLatencyMs": int(r["avg_latency_ms"]),
            }
            for r in pm_rows
        ],
        "byRole": [
            {
                "role": r["user_role"],
                "userRole": r["user_role"],
                "requests": int(r["requests"]),
                "totalTokens": int(r["total_tokens"]),
                "rateLimitedCount": int(r["rate_limited_count"]),
            }
            for r in role_rows
        ],
        "recentLogs": [
            {
                "id": int(r["id"]),
                "username": r["username"] or "anonymous",
                "role": r["user_role"],
                "userRole": r["user_role"],
                "provider": r["provider"],
                "model": r["model"],
                "keySlot": r["key_slot"],
                "promptTokens": int(r["prompt_tokens"]),
                "completionTokens": int(r["completion_tokens"]),
                "totalTokens": int(r["total_tokens"]),
                "rtkCharsSaved": int(r["rtk_chars_saved"]),
                "latencyMs": int(r["latency_ms"]),
                "toolCallsCount": int(r["tool_calls_count"]),
                "status": r["status"],
                "errorCode": r["error_code"],
                "failoverUsed": bool(r["failover_used"]),
                "language": r["language"],
                "createdAt": r["created_at"].isoformat() if r.get("created_at") else None,
            }
            for r in recent_rows
        ],
    }
