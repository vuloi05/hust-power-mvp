"""9Router multi-provider LLM routing engine with failover, CoT filtering, and SSE usage capture."""

import asyncio
import contextlib
import json
import logging
import re
import secrets
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal

import httpx

from app.config import settings
from app.core.http_client import http_client_manager
from app.core.rtk import RtkCompressor

if TYPE_CHECKING:
    from app.services.config_service import AiConfigView

logger = logging.getLogger("app.core.llm_router")

VendorType = Literal["groq", "openrouter", "orcarouter"]

_STRIP_FIELDS = frozenset({"reasoning_details", "reasoning_content", "refusal"})
_SECURE_RNG = secrets.SystemRandom()

_THINK_TAG_CLOSED_RE = re.compile(
    r"<\s*(?:think|thought|subconscious_stream|metacognitive_audit)\b[^>]*>.*?"
    r"</\s*(?:think|thought|subconscious_stream|metacognitive_audit)\b[^>]*>",
    re.DOTALL | re.IGNORECASE,
)
_THINK_TAG_UNCLOSED_RE = re.compile(
    r"<\s*(?:think|thought|subconscious_stream|metacognitive_audit)\b[^>]*>.*",
    re.DOTALL | re.IGNORECASE,
)
_THINK_TAG_DANGLING_RE = re.compile(
    r"</\s*(?:think|thought|subconscious_stream|metacognitive_audit)\b[^>]*>",
    re.IGNORECASE,
)

_COT_LEAK_PATTERNS = re.compile(
    r"^(?:"
    r"Here(?:'s|\s+is)\s+(?:a\s+)?(?:my\s+)?thinking\s+process[:.]?\s*(?:\n|$)"
    r"|Okay,\s+let(?:'s|'s)\s+tackle\s+this\b[:.]?\s*"
    r"|Let\s+me\s+(?:think|work)\s+through\s+this\b[:.]?\s*"
    r"|Let\s+me\s+(?:first\s+)?analyze\b[:.]?\s*"
    r"|First,\s+I\s+need\s+to\s+recall\b[:.]?\s*"
    r"|I\s+need\s+to\s+recall\b[:.]?\s*"
    r"|Let\s+me\s+break\s+(?:this|it)\s+down\b[:.]?\s*"
    r"|Thinking\s+(?:process|through\s+this)\s*[:.]?\s*(?:\n|$)"
    r"|Step-by-step\s+(?:analysis|reasoning)\s*[:.]?\s*(?:\n|$)"
    r")",
    re.IGNORECASE,
)
_COT_NUMBERED_BLOCK = re.compile(
    r"^(?:\d+\.\s+\*{0,2}(?:Analyze|Identify|Formulate|Plan|Consider|Check|Review)\b.*\n){2,}",
    re.MULTILINE | re.IGNORECASE,
)
_COT_META_VERBS = (
    r"(?:Analyze|Identify|Formulate|Plan|Consider|Check|Review|Recall|"
    r"Understand|Determine|Evaluate|Assess|Verify|Examine|Break\s+down|"
    r"Note|Summarize|Draft|Think|Look\s+up|Reason|Constraint|Goal|Intent|"
    r"The\s+user|User(?:'s)?\s+(?:request|question|query|intent|asks?|wants?))"
)
_COT_META_STEP_LINE_RE = re.compile(
    rf"^\s*(?:\d+[.)]|[-*+])\s+\*{{0,2}}{_COT_META_VERBS}\b",
    re.IGNORECASE,
)
_COT_META_PROSE_RE = re.compile(
    r"^\s*(?:"
    r"Wait,?\s+(?:let\s+me|I\s+should|no)\b"
    r"|(?:So|Thus|Therefore),?\s+the\s+user\b"
    r"|The\s+user\s+(?:is\s+asking|wants|asked)\b"
    r"|I\s+(?:should|need\s+to|will)\s+(?:check|call|answer|respond|use|verify|look)\b"
    r"|Let(?:'s|'s)\s+(?:check|see|verify|look|analyze|review)\b"
    r")",
    re.IGNORECASE,
)
_HAS_WORD_CHAR_RE = re.compile(r"[A-Za-z0-9\u00C0-\u024F\u1E00-\u1EFF\u3040-\u30ff\u4e00-\u9fff]")
_RETRY_AFTER_TEXT_RE = re.compile(r"try again in ([\d\.]+)s", re.IGNORECASE)
_SECRET_SCRUB_RE = re.compile(
    r"(?:gsk_[A-Za-z0-9_-]{4,}|sk-or-[A-Za-z0-9_-]{4,}|sk-orca-[A-Za-z0-9_-]{4,}"
    r"|orca-[A-Za-z0-9_-]{4,}|Bearer\s+[A-Za-z0-9._~+/=-]{4,})",
    re.IGNORECASE,
)

_MAX_KEY_ATTEMPTS_PER_TIER = 7
_MAX_5XX_ATTEMPTS_PER_TIER = 2
_SERVER_ERROR_KEY_COOLDOWN_S = 15.0
_MODEL_UNAVAILABLE_BACKOFF_S = 300.0
_FORCE_NO_RETRY_COOLDOWN_S = 3600.0
_FREE_MODELS_PER_DAY_COOLDOWN_S = 300.0
_RETRY_AFTER_CAP_S = 120.0
_META_RETRY_AFTER_MIN_S = 30.0
_META_RETRY_AFTER_MAX_S = 900.0
_CONNECT_TIMEOUT_CAP_S = 8.0
_WRITE_TIMEOUT_CAP_S = 15.0
_STREAM_PREAMBLE_BUFFER_BYTES = 2400
_STREAM_PREAMBLE_HEAD_LEN = 220
_STREAM_PREAMBLE_READY_MIN_LEN = 32
_STREAM_PREAMBLE_READY_NL_MIN_LEN = 20
_MIN_RECOVERY_REMAINING_S = 5.0
_DEFAULT_RECOVERY_REMAINING_S = 20.0
_ERROR_LOG_SNIPPET_LEN = 160


def _scrub_secrets(text: str) -> str:
    """Mask API key prefixes and Bearer tokens before logging upstream payloads."""
    if not text:
        return ""

    def _replace(match: re.Match[str]) -> str:
        token = match.group(0)
        lowered = token.lower()
        if lowered.startswith("bearer "):
            return "Bearer ***"
        if lowered.startswith("gsk_"):
            return "gsk_***"
        if lowered.startswith("sk-or-"):
            return "sk-or-***"
        if lowered.startswith("sk-orca-"):
            return "sk-orca-***"
        if lowered.startswith("orca-"):
            return "orca-***"
        return "***"

    return _SECRET_SCRUB_RE.sub(_replace, text)


def _mask_api_key(api_key: str) -> str:
    if len(api_key) > 10:
        return f"{api_key[:6]}***{api_key[-4:]}"
    return "***"


@dataclass(frozen=True, slots=True)
class RouterModelConfig:
    primary_provider: VendorType = "groq"
    groq_model: str = "openai/gpt-oss-120b"
    groq_model_fallback: str = "qwen/qwen3.8-27b"
    openrouter_model: str = "nvidia/nemotron-3-ultra-550b-a55b:free"
    openrouter_model_fallback: str = "nvidia/nemotron-3-super-120b-a12b:free"
    orcarouter_model: str = "deepseek/deepseek-v4-flash-free"
    orcarouter_model_fallback: str = "tencent/hy4-preview-free"
    reasoning_effort: str = "medium"


class KeyEntry:
    """Individual API key state with usage tracking and adaptive cooldown."""

    __slots__ = (
        "key_id",
        "api_key",
        "masked_key",
        "provider_name",
        "available_at",
        "usage_count",
        "fail_count",
        "rate_limit_count",
        "is_dead",
    )

    def __init__(self, key_id: int, api_key: str, provider_name: str) -> None:
        self.key_id = key_id
        self.api_key = api_key.strip()
        self.masked_key = _mask_api_key(self.api_key)
        self.provider_name = provider_name
        self.available_at: float = 0.0
        self.usage_count: int = 0
        self.fail_count: int = 0
        self.rate_limit_count: int = 0
        self.is_dead: bool = False

    def is_available(self, now: float) -> bool:
        return not self.is_dead and now >= self.available_at


class Provider:
    """Provider tier with usage-balanced key rotation and jittered cooldown."""

    def __init__(
        self,
        *,
        name: str,
        vendor: VendorType,
        tier: int,
        base_url: str,
        default_model: str,
        api_keys: list[str],
        extra_headers: dict[str, str] | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.name = name
        self.vendor: VendorType = vendor
        self.tier = tier
        self.base_url = base_url
        self.default_model = default_model
        self.extra_headers = extra_headers or {}
        self._clock: Callable[[], float] = clock or time.time
        self._lock = asyncio.Lock()
        self.total_requests: int = 0
        self.successful_requests: int = 0
        self._slow_until: float = 0.0
        self._unavailable_models: dict[str, float] = {}
        self.keys: list[KeyEntry] = []

        for idx, raw_key in enumerate(api_keys):
            clean = raw_key.strip() if raw_key else ""
            if clean:
                self.keys.append(KeyEntry(idx + 1, clean, name))

    @property
    def has_keys(self) -> bool:
        return len(self.keys) > 0

    def active_key_count(self) -> int:
        now = self._clock()
        return sum(1 for k in self.keys if k.is_available(now))

    def soonest_available_in(self) -> float | None:
        now = self._clock()
        waits = [max(0.0, k.available_at - now) for k in self.keys if not k.is_dead]
        return min(waits) if waits else None

    def is_slow_backed_off(self) -> bool:
        return self._clock() < self._slow_until

    def mark_slow_timeout(self, backoff_seconds: float = 45.0) -> None:
        self._slow_until = self._clock() + max(0.0, backoff_seconds)

    def is_model_unavailable(self, model: str) -> bool:
        return self._clock() < self._unavailable_models.get(model, 0.0)

    def mark_model_unavailable(self, model: str, backoff_seconds: float = 300.0) -> None:
        self._unavailable_models[model] = self._clock() + max(0.0, backoff_seconds)

    async def get_next_key(
        self,
        *,
        allow_cooldown_fallback: bool = True,
        exclude_key_ids: set[int] | None = None,
    ) -> KeyEntry | None:
        async with self._lock:
            if not self.keys:
                return None

            excluded = exclude_key_ids or set()
            now = self._clock()
            available = [k for k in self.keys if k.is_available(now) and k.key_id not in excluded]
            if available:
                available.sort(key=lambda k: (k.usage_count, k.key_id))
                selected = available[0]
                selected.usage_count += 1
                return selected

            if not allow_cooldown_fallback:
                return None

            usable = [k for k in self.keys if not k.is_dead and k.key_id not in excluded]
            if usable:
                usable.sort(key=lambda k: (k.available_at, k.usage_count, k.key_id))
                selected = usable[0]
                selected.usage_count += 1
                return selected

            return None

    async def mark_rate_limited(self, key_entry: KeyEntry, cooldown_seconds: float = 25.0) -> float:
        async with self._lock:
            key_entry.rate_limit_count += 1
            key_entry.fail_count += 1
            jitter = _SECURE_RNG.uniform(0.8, 1.2)
            applied = max(1.0, cooldown_seconds * jitter)
            key_entry.available_at = self._clock() + applied
            logger.warning(
                "[9Router] Provider '%s' Key #%d hit rate limit. Cooldown %.1fs",
                self.name,
                key_entry.key_id,
                applied,
            )
            return applied

    async def mark_success(self, key_entry: KeyEntry) -> None:
        async with self._lock:
            self.total_requests += 1
            self.successful_requests += 1

    async def mark_dead(self, key_entry: KeyEntry) -> None:
        async with self._lock:
            key_entry.is_dead = True
            key_entry.fail_count += 1
            logger.error(
                "[9Router] Provider '%s' Key #%d permanently marked dead (401)",
                self.name,
                key_entry.key_id,
            )


_RETIRED_OPENROUTER_MODEL_REPLACEMENTS: dict[str, str] = {
    "nvidia/nemotron-3-super-120b-a12b:free": "nvidia/nemotron-3.5-lightning:free",
}
_OPENROUTER_EMERGENCY_FREE_MODEL = "google/gemma-4-26b-a4b-it:free"
_GROQ_EMERGENCY_MODEL = "openai/gpt-oss-20b"


class LlmRouter:
    """9Router multi-provider engine with dynamic config, fast-failover, and streaming telemetry."""

    def __init__(
        self,
        *,
        http_client: httpx.AsyncClient | None = None,
        clock: Callable[[], float] | None = None,
        groq_keys: list[str] | None = None,
        openrouter_keys: list[str] | None = None,
        orcarouter_keys: list[str] | None = None,
        attempt_timeout_later_s: float = 14.0,
        attempt_timeout_final_s: float = 22.0,
        slow_tier_backoff_s: float = 45.0,
        rate_limit_retry_wait_s: float = 2.5,
    ) -> None:
        self.rtk = RtkCompressor()
        self._http_client_override = http_client
        self._clock: Callable[[], float] = clock or time.time
        self._attempt_timeout_later_s = max(0.05, attempt_timeout_later_s)
        self._attempt_timeout_final_s = max(0.05, attempt_timeout_final_s)
        self._slow_tier_backoff_s = max(0.0, slow_tier_backoff_s)
        self._rate_limit_retry_wait_s = max(0.0, rate_limit_retry_wait_s)
        self._model_aliases: dict[tuple[str, str], str] = {}
        self._groq_emergency_provider: Provider | None = None
        self.providers: dict[str, Provider] = {}
        self.total_routed: int = 0
        self.total_failovers: int = 0

        self._init_providers(
            groq_keys=settings.groq_keys if groq_keys is None else groq_keys,
            openrouter_keys=settings.openrouter_keys if openrouter_keys is None else openrouter_keys,
            orcarouter_keys=settings.orcarouter_keys if orcarouter_keys is None else orcarouter_keys,
        )
        logger.info(
            "[9Router] Initialized %d provider tier(s), %d key slot(s)",
            len(self.providers),
            sum(len(p.keys) for p in self.providers.values()),
        )

    @property
    def _client(self) -> httpx.AsyncClient:
        if self._http_client_override is not None:
            return self._http_client_override
        return http_client_manager.get_client()

    def _init_providers(
        self,
        *,
        groq_keys: list[str],
        openrouter_keys: list[str],
        orcarouter_keys: list[str],
    ) -> None:
        if groq_keys:
            self.providers["groq"] = Provider(
                name="groq",
                vendor="groq",
                tier=1,
                base_url=settings.GROQ_API_URL,
                default_model=settings.GROQ_MODEL,
                api_keys=groq_keys,
                clock=self._clock,
            )
            self.providers["groq_fallback"] = Provider(
                name="groq_fallback",
                vendor="groq",
                tier=2,
                base_url=settings.GROQ_API_URL,
                default_model=settings.GROQ_MODEL_FALLBACK,
                api_keys=groq_keys,
                clock=self._clock,
            )
            self._groq_emergency_provider = Provider(
                name="groq_emergency",
                vendor="groq",
                tier=7,
                base_url=settings.GROQ_API_URL,
                default_model=_GROQ_EMERGENCY_MODEL,
                api_keys=groq_keys,
                clock=self._clock,
            )

        if orcarouter_keys:
            self.providers["orcarouter"] = Provider(
                name="orcarouter",
                vendor="orcarouter",
                tier=3,
                base_url=settings.ORCAROUTER_API_URL,
                default_model=settings.ORCAROUTER_MODEL,
                api_keys=orcarouter_keys,
                clock=self._clock,
            )
            self.providers["orcarouter_fallback"] = Provider(
                name="orcarouter_fallback",
                vendor="orcarouter",
                tier=4,
                base_url=settings.ORCAROUTER_API_URL,
                default_model=settings.ORCAROUTER_MODEL_FALLBACK,
                api_keys=orcarouter_keys,
                clock=self._clock,
            )

        or_extra = {
            "HTTP-Referer": settings.HUST_POWER_PUBLIC_URL,
            "X-Title": "HustPower AI (9Router)",
        }
        if openrouter_keys:
            self.providers["openrouter"] = Provider(
                name="openrouter",
                vendor="openrouter",
                tier=5,
                base_url=settings.OPENROUTER_API_URL,
                default_model=settings.OPENROUTER_MODEL,
                api_keys=openrouter_keys,
                extra_headers=or_extra,
                clock=self._clock,
            )
            self.providers["openrouter_fallback"] = Provider(
                name="openrouter_fallback",
                vendor="openrouter",
                tier=6,
                base_url=settings.OPENROUTER_API_URL,
                default_model=settings.OPENROUTER_MODEL_FALLBACK,
                api_keys=openrouter_keys,
                extra_headers=or_extra,
                clock=self._clock,
            )

    @property
    def has_active_providers(self) -> bool:
        return any(p.active_key_count() > 0 for p in self.providers.values())

    def _resolve_execution_plan(
        self,
        router_config: RouterModelConfig | None,
        requested_model: str | None = None,
    ) -> list[tuple[Provider, str]]:
        cfg = router_config or RouterModelConfig(
            primary_provider="groq",
            groq_model=settings.GROQ_MODEL,
            groq_model_fallback=settings.GROQ_MODEL_FALLBACK,
            openrouter_model=settings.OPENROUTER_MODEL,
            openrouter_model_fallback=settings.OPENROUTER_MODEL_FALLBACK,
            orcarouter_model=settings.ORCAROUTER_MODEL,
            orcarouter_model_fallback=settings.ORCAROUTER_MODEL_FALLBACK,
            reasoning_effort=settings.GROQ_REASONING_EFFORT_DEFAULT,
        )

        if cfg.primary_provider == "orcarouter":
            order = [
                ("orcarouter", cfg.orcarouter_model),
                ("orcarouter_fallback", cfg.orcarouter_model_fallback),
                ("groq", cfg.groq_model),
                ("groq_fallback", cfg.groq_model_fallback),
                ("openrouter", cfg.openrouter_model),
                ("openrouter_fallback", cfg.openrouter_model_fallback),
            ]
        elif cfg.primary_provider == "openrouter":
            order = [
                ("openrouter", cfg.openrouter_model),
                ("openrouter_fallback", cfg.openrouter_model_fallback),
                ("groq", cfg.groq_model),
                ("groq_fallback", cfg.groq_model_fallback),
                ("orcarouter", cfg.orcarouter_model),
                ("orcarouter_fallback", cfg.orcarouter_model_fallback),
            ]
        else:
            order = [
                ("groq", cfg.groq_model),
                ("groq_fallback", cfg.groq_model_fallback),
                ("orcarouter", cfg.orcarouter_model),
                ("orcarouter_fallback", cfg.orcarouter_model_fallback),
                ("openrouter", cfg.openrouter_model),
                ("openrouter_fallback", cfg.openrouter_model_fallback),
            ]

        plan: list[tuple[Provider, str]] = []
        seen_vendor_model: set[tuple[str, str]] = set()
        for tier_name, tier_model in order:
            provider = self.providers.get(tier_name)
            if not provider or not provider.has_keys:
                continue
            resolved_model = requested_model or tier_model or provider.default_model
            if not requested_model:
                resolved_model = self._model_aliases.get((provider.vendor, resolved_model), resolved_model)
            key = (provider.vendor, resolved_model)
            if key in seen_vendor_model and not requested_model:
                continue
            seen_vendor_model.add(key)
            plan.append((provider, resolved_model))
        return plan

    @staticmethod
    def _order_execution_plan(plan: list[tuple[Provider, str]]) -> list[tuple[int, Provider, str]]:
        indexed = [(idx, p, m) for idx, (p, m) in enumerate(plan)]
        available = [(idx, p, m) for idx, p, m in indexed if not p.is_model_unavailable(m)]
        candidates = available if available else indexed
        active = [(idx, p, m) for idx, p, m in candidates if not p.is_slow_backed_off()]
        deferred = [(idx, p, m) for idx, p, m in candidates if p.is_slow_backed_off()]
        return active + deferred

    async def _propagate_dead_key(self, vendor: VendorType, api_key: str) -> None:
        """Propagate 401 dead status to sibling tiers sharing the same vendor API key."""
        for provider in self.providers.values():
            if provider.vendor != vendor:
                continue
            for entry in provider.keys:
                if entry.api_key == api_key and not entry.is_dead:
                    await provider.mark_dead(entry)

    @staticmethod
    def _sanitize_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        cleaned: list[dict[str, Any]] = []
        for msg in messages:
            if isinstance(msg, dict):
                cleaned.append({k: v for k, v in msg.items() if k not in _STRIP_FIELDS})
            else:
                cleaned.append(msg)
        return cleaned

    @staticmethod
    def _inject_reasoning_params(
        payload: dict[str, Any],
        provider: Provider,
        model_name: str,
        reasoning_effort: str | None,
    ) -> None:
        if provider.vendor != "groq" or not reasoning_effort:
            return
        effort = reasoning_effort.lower().strip()
        if effort not in ("low", "medium", "high"):
            return
        lower_model = model_name.lower()
        if "qwen" in lower_model:
            payload["reasoning_effort"] = effort
            payload["reasoning_format"] = "hidden"
        elif "gpt-oss" in lower_model:
            payload["reasoning_effort"] = effort

    @staticmethod
    def _parse_retry_after(resp: httpx.Response, default_seconds: float = 25.0) -> float:
        if resp.headers.get("x-should-retry", "").strip().lower() == "false":
            return _FORCE_NO_RETRY_COOLDOWN_S
        if "err_free_access_denied" in resp.text:
            return _FORCE_NO_RETRY_COOLDOWN_S
        if "free-models-per-day" in resp.text:
            return _FREE_MODELS_PER_DAY_COOLDOWN_S
        header_val = resp.headers.get("retry-after")
        if header_val:
            try:
                return min(_RETRY_AFTER_CAP_S, max(1.0, float(header_val)))
            except ValueError:
                pass
        try:
            err_json = resp.json()
            if isinstance(err_json, dict):
                meta = (err_json.get("error") or {}).get("metadata") or {}
                if isinstance(meta, dict) and meta.get("retry_after_seconds") is not None:
                    return min(
                        _META_RETRY_AFTER_MAX_S,
                        max(_META_RETRY_AFTER_MIN_S, float(meta["retry_after_seconds"])),
                    )
        except (ValueError, TypeError):
            pass
        match = _RETRY_AFTER_TEXT_RE.search(resp.text)
        if match:
            try:
                return min(_RETRY_AFTER_CAP_S, max(1.0, float(match.group(1)) + 0.5))
            except ValueError:
                pass
        return default_seconds

    def _append_emergency_tiers(
        self,
        ordered_plan: list[tuple[int, Provider, str]],
        requested_model: str | None,
    ) -> bool:
        if requested_model:
            return False
        added = False
        if (
            self._groq_emergency_provider is not None
            and self._groq_emergency_provider.has_keys
            and not self._groq_emergency_provider.is_model_unavailable(_GROQ_EMERGENCY_MODEL)
            and all(m != _GROQ_EMERGENCY_MODEL for _, _, m in ordered_plan)
        ):
            ordered_plan.append((len(ordered_plan), self._groq_emergency_provider, _GROQ_EMERGENCY_MODEL))
            added = True
        if (
            (or_fb := self.providers.get("openrouter_fallback")) is not None
            and or_fb.has_keys
            and not or_fb.is_model_unavailable(_OPENROUTER_EMERGENCY_FREE_MODEL)
            and all(m != _OPENROUTER_EMERGENCY_FREE_MODEL for _, _, m in ordered_plan)
        ):
            ordered_plan.append((len(ordered_plan), or_fb, _OPENROUTER_EMERGENCY_FREE_MODEL))
            added = True
        if added:
            self.total_failovers += 1
        return added

    @staticmethod
    def _default_rate_limit_cooldown(provider: Provider) -> float:
        # OpenRouter :free 429s without Retry-After are typically short burst throttles.
        return 5.0 if provider.vendor == "openrouter" else 25.0

    @staticmethod
    def _is_cot_paragraph(para: str) -> bool:
        stripped = para.strip()
        if not stripped:
            return True
        if _COT_LEAK_PATTERNS.search(stripped[:160]):
            return True
        if _COT_NUMBERED_BLOCK.search(stripped):
            return True
        if _COT_META_PROSE_RE.search(stripped[:160]):
            return True
        lines = [ln for ln in stripped.splitlines() if ln.strip()]
        return bool(lines and all(_COT_META_STEP_LINE_RE.match(ln) for ln in lines))

    @staticmethod
    def strip_thinking_and_cot(content: str) -> str:
        """Strip <think>/<thought>/<subconscious_stream> tags and leaked CoT preambles across vi/en/ja."""
        if not content:
            return content

        cleaned = _THINK_TAG_CLOSED_RE.sub("", content)
        cleaned = _THINK_TAG_UNCLOSED_RE.sub("", cleaned)
        cleaned = _THINK_TAG_DANGLING_RE.sub("", cleaned).strip()
        if not cleaned:
            return ""

        sep_match = re.search(r"\n(?:---+|={3,})\n", cleaned)
        if sep_match and _COT_LEAK_PATTERNS.search(cleaned[: sep_match.start() + 10]):
            after_sep = cleaned[sep_match.end() :].strip()
            if after_sep:
                return after_sep

        if _COT_LEAK_PATTERNS.search(cleaned[:_STREAM_PREAMBLE_HEAD_LEN]):
            paragraphs = re.split(r"\n\n+", cleaned)
            real_paragraphs: list[str] = []
            in_cot = True
            for para in paragraphs:
                if in_cot:
                    if not LlmRouter._is_cot_paragraph(para) and _HAS_WORD_CHAR_RE.search(para):
                        in_cot = False
                if not in_cot:
                    real_paragraphs.append(para)
            if real_paragraphs:
                joined = "\n\n".join(real_paragraphs).strip()
                if joined and _HAS_WORD_CHAR_RE.search(joined):
                    return joined

            # Handle single-newline CoT preambles without blank paragraph breaks
            lines = cleaned.splitlines()
            first_real_idx: int | None = None
            for idx, ln in enumerate(lines):
                stripped_ln = ln.strip()
                if not stripped_ln:
                    continue
                if (
                    _COT_LEAK_PATTERNS.search(stripped_ln[:160])
                    or _COT_META_STEP_LINE_RE.match(ln)
                    or _COT_META_PROSE_RE.search(stripped_ln[:160])
                ):
                    continue
                if _HAS_WORD_CHAR_RE.search(stripped_ln):
                    first_real_idx = idx
                    break
            if first_real_idx is not None and first_real_idx > 0:
                tail = "\n".join(lines[first_real_idx:]).strip()
                if tail:
                    return tail

        return cleaned

    @staticmethod
    def _rehydrate_failed_tool_call(raw: str) -> list[dict[str, Any]] | None:
        """Parse Groq failed_generation strings into valid OpenAI-compatible tool_calls."""
        if not raw or not isinstance(raw, str):
            return None

        text = raw.strip()
        tool_calls: list[dict[str, Any]] = []

        if text.startswith("```"):
            lines = text.splitlines()
            if len(lines) >= 2 and lines[0].startswith("```") and lines[-1].startswith("```"):
                text = "\n".join(lines[1:-1]).strip()

        def _make_tool_call(name: str, args: Any, idx: int = 0) -> dict[str, Any] | None:
            clean_name = name.strip() if isinstance(name, str) else ""
            if not clean_name:
                return None
            if isinstance(args, dict):
                args_str = json.dumps(args, ensure_ascii=False)
            elif isinstance(args, str):
                args_str = args
            else:
                args_str = json.dumps(args, ensure_ascii=False) if args is not None else "{}"
            return {
                "id": f"call_groq_rec_{int(time.time())}_{idx}",
                "type": "function",
                "function": {"name": clean_name, "arguments": args_str},
            }

        parsed_json = None
        try:
            parsed_json = json.loads(text)
        except ValueError:
            start = text.find("{")
            end = text.rfind("}")
            if start != -1 and end > start:
                try:
                    parsed_json = json.loads(text[start : end + 1])
                except ValueError:
                    pass

        if parsed_json is not None:
            items = parsed_json if isinstance(parsed_json, list) else [parsed_json]
            for idx, item in enumerate(items):
                if not isinstance(item, dict):
                    continue
                if "name" in item and ("arguments" in item or "parameters" in item):
                    tc = _make_tool_call(item["name"], item.get("arguments", item.get("parameters")), idx)
                    if tc:
                        tool_calls.append(tc)
                elif "function" in item and isinstance(item["function"], dict):
                    fn = item["function"]
                    tc = _make_tool_call(fn.get("name", ""), fn.get("arguments", {}), idx)
                    if tc:
                        tool_calls.append(tc)
            if tool_calls:
                return tool_calls

        p1 = re.findall(r"<function=([a-zA-Z0-9_]+)[^>]*>(.*?)(?:</function>|$)", text, re.DOTALL)
        for fn_name, fn_args_str in p1:
            if "<parameter=" in fn_args_str or "</parameter>" in fn_args_str:
                continue
            start = fn_args_str.find("{")
            end = fn_args_str.rfind("}")
            if start != -1 and end > start:
                try:
                    args = json.loads(fn_args_str[start : end + 1])
                    tc = _make_tool_call(fn_name, args, len(tool_calls))
                    if tc:
                        tool_calls.append(tc)
                except ValueError:
                    pass

        p2 = re.findall(
            r"<function>([a-zA-Z0-9_]+)</function>\s*({.*?})(?:</function>|$)",
            text,
            re.DOTALL,
        )
        for fn_name, fn_args_str in p2:
            try:
                args = json.loads(fn_args_str)
                tc = _make_tool_call(fn_name, args, len(tool_calls))
                if tc:
                    tool_calls.append(tc)
            except ValueError:
                pass

        for block in re.findall(r"<tool_call>(.*?)</tool_call>", text, re.DOTALL):
            fn_match = re.search(r"<function=([a-zA-Z0-9_]+)>", block)
            if not fn_match:
                continue
            params = re.findall(r"<parameter=([a-zA-Z0-9_]+)>(.*?)</parameter>", block, re.DOTALL)
            if params:
                args = {k: v.strip() for k, v in params}
                tc = _make_tool_call(fn_match.group(1), args, len(tool_calls))
                if tc:
                    tool_calls.append(tc)

        return tool_calls if tool_calls else None

    @staticmethod
    def _build_usage_dict(
        raw_usage: dict[str, Any] | None,
        messages: list[dict[str, Any]],
        output_text: str,
    ) -> dict[str, int]:
        if isinstance(raw_usage, dict):
            prompt_t = int(raw_usage.get("prompt_tokens") or 0)
            completion_t = int(raw_usage.get("completion_tokens") or 0)
            total_t = int(raw_usage.get("total_tokens") or (prompt_t + completion_t))
            if total_t > 0 or prompt_t > 0 or completion_t > 0:
                return {
                    "prompt_tokens": max(0, prompt_t),
                    "completion_tokens": max(0, completion_t),
                    "total_tokens": max(0, total_t),
                }
        prompt_text = " ".join(str(m.get("content") or "") for m in messages if isinstance(m, dict))
        prompt_est = RtkCompressor.estimate_tokens(prompt_text)
        completion_est = RtkCompressor.estimate_tokens(output_text) if output_text else 0
        return {
            "prompt_tokens": prompt_est,
            "completion_tokens": completion_est,
            "total_tokens": prompt_est + completion_est,
        }

    @staticmethod
    def _has_available_later_tier(
        ordered_plan: list[tuple[int, Provider, str]],
        current_pos: int,
    ) -> bool:
        return any(
            p.active_key_count() > 0 and not p.is_model_unavailable(m)
            for _, p, m in ordered_plan[current_pos + 1 :]
        )

    def _compute_attempt_budget(
        self,
        *,
        later_available: bool,
        deadline: float | None,
        loop: asyncio.AbstractEventLoop,
    ) -> float | None:
        base_budget = self._attempt_timeout_later_s if later_available else self._attempt_timeout_final_s
        if deadline is None:
            return base_budget
        remaining = deadline - loop.time()
        if remaining <= 0.05:
            return None
        if later_available:
            # Reserve time for at least one fallback tier inside the caller deadline.
            return min(base_budget, max(min(remaining, 1.5), remaining * 0.55))
        return min(base_budget, remaining)

    def _select_rate_limit_recovery(
        self,
        ordered_plan: list[tuple[int, Provider, str]],
        requested_model: str | None,
        remaining_dl: float,
    ) -> tuple[float, int, Provider, str] | None:
        candidates: list[tuple[float, int, int, Provider, str]] = []
        seen_pairs: set[tuple[str, str]] = set()

        def _add_candidate(priority: int, tier_idx: int, provider: Provider | None, model: str) -> None:
            if provider is None or not provider.has_keys or provider.is_model_unavailable(model):
                return
            pair = (provider.name, model)
            if pair in seen_pairs:
                return
            soonest = provider.soonest_available_in()
            if soonest is None:
                return
            seen_pairs.add(pair)
            candidates.append((soonest, priority, tier_idx, provider, model))

        _add_candidate(0, len(ordered_plan), self._groq_emergency_provider, _GROQ_EMERGENCY_MODEL)
        or_fb = self.providers.get("openrouter_fallback")
        if not requested_model:
            _add_candidate(2, len(ordered_plan), or_fb, _OPENROUTER_EMERGENCY_FREE_MODEL)
        for tier_idx, provider, model in ordered_plan:
            _add_candidate(1, tier_idx, provider, model)

        if not candidates:
            return None

        candidates.sort(key=lambda item: (item[0], item[1], item[2]))
        soonest_s, _, tier_idx, provider, model = candidates[0]
        adaptive_cap = 6.0 if self._rate_limit_retry_wait_s >= 0.5 else self._rate_limit_retry_wait_s
        budget_cap = min(adaptive_cap, remaining_dl * 0.35)
        if soonest_s > 0.05 and soonest_s + 0.15 <= budget_cap:
            wait_s = max(self._rate_limit_retry_wait_s, soonest_s + 0.15)
        else:
            wait_s = min(self._rate_limit_retry_wait_s, remaining_dl * 0.25)
        return min(wait_s, budget_cap), tier_idx, provider, model

    def _flush_stream_preamble(self, buf: str, *, final: bool) -> tuple[str, str, bool]:
        """Hold initial stream text briefly to strip plain-text CoT preambles before emitting deltas."""
        if final:
            return self.strip_thinking_and_cot(buf), "", True

        stripped_head = buf.lstrip()
        if not stripped_head:
            return "", buf, False

        is_cot_prefix = bool(_COT_LEAK_PATTERNS.search(stripped_head[:_STREAM_PREAMBLE_HEAD_LEN]))
        if is_cot_prefix:
            candidate = self.strip_thinking_and_cot(buf)
            ready = bool(
                candidate
                and candidate != buf.strip()
                and (
                    len(candidate) >= _STREAM_PREAMBLE_READY_MIN_LEN
                    or ("\n" in candidate and len(candidate) >= _STREAM_PREAMBLE_READY_NL_MIN_LEN)
                )
            )
            if ready or len(buf) >= _STREAM_PREAMBLE_BUFFER_BYTES:
                if candidate:
                    buf_rstrip = buf.rstrip()
                    trailing_ws = buf[len(buf_rstrip) :]
                    if trailing_ws and buf_rstrip.replace("\r\n", "\n").endswith(candidate):
                        return candidate + trailing_ws, "", True
                return candidate, "", True
            return "", buf, False

        if len(buf) >= _STREAM_PREAMBLE_HEAD_LEN or "\n\n" in buf:
            return buf, "", True

        return "", buf, False

    @staticmethod
    def _build_request_headers(key_entry: KeyEntry, provider: Provider) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {key_entry.api_key}",
            "Content-Type": "application/json",
            **provider.extra_headers,
        }

    @staticmethod
    def _build_timeout(attempt_budget: float) -> httpx.Timeout:
        return httpx.Timeout(
            connect=min(_CONNECT_TIMEOUT_CAP_S, attempt_budget),
            read=attempt_budget,
            write=min(_WRITE_TIMEOUT_CAP_S, attempt_budget),
            pool=min(_CONNECT_TIMEOUT_CAP_S, attempt_budget),
        )

    @staticmethod
    def _build_9router_meta(
        *,
        provider: Provider,
        tier_idx: int,
        pos_idx: int,
        model_to_use: str,
        key_entry: KeyEntry,
        latency_ms: int,
    ) -> dict[str, Any]:
        failover_used = tier_idx > 0 or pos_idx > 0
        return {
            "provider": provider.vendor,
            "tier_name": provider.name,
            "tier": tier_idx + 1,
            "model": model_to_use,
            "key_slot": key_entry.key_id,
            "latency_ms": latency_ms,
            "failover_used": failover_used,
            "status": "FAILOVER" if failover_used else "SUCCESS",
        }

    def _resolve_retired_alias(
        self,
        *,
        provider: Provider,
        model_to_use: str,
        requested_model: str | None,
        retired_alias_used: bool,
        log_tag: str,
    ) -> str | None:
        replacement = (
            _RETIRED_OPENROUTER_MODEL_REPLACEMENTS.get(model_to_use)
            if (provider.vendor == "openrouter" and not requested_model)
            else None
        )
        if replacement and replacement != model_to_use and not retired_alias_used:
            logger.warning(
                "[%s] Model '%s' returned 404 on '%s'; switching to '%s'",
                log_tag,
                model_to_use,
                provider.name,
                replacement,
            )
            self._model_aliases[(provider.vendor, model_to_use)] = replacement
            return replacement
        return None

    async def _handle_common_http_error(
        self,
        *,
        resp: httpx.Response,
        provider: Provider,
        key_entry: KeyEntry,
        model_to_use: str,
        requested_model: str | None,
        retired_alias_used: bool,
        later_available: bool,
        server_error_count: int,
        log_tag: str,
    ) -> tuple[str, str | None, bool, int]:
        """
        Handle shared 413/429, 401, 402, 404, and 5xx HTTP errors.
        Returns (action, new_model, rate_limited_seen, updated_server_error_count)
        where action is 'continue', 'break', 'retry_alias', or 'unhandled'.
        """
        status = resp.status_code
        if status in (413, 429):
            cooldown = self._parse_retry_after(
                resp, default_seconds=self._default_rate_limit_cooldown(provider)
            )
            await provider.mark_rate_limited(key_entry, cooldown_seconds=cooldown)
            return "continue", None, True, server_error_count

        if status == 401:
            await provider.mark_dead(key_entry)
            await self._propagate_dead_key(provider.vendor, key_entry.api_key)
            return "continue", None, False, server_error_count

        if status == 402:
            provider.mark_model_unavailable(model_to_use, _MODEL_UNAVAILABLE_BACKOFF_S)
            logger.warning(
                "[%s] Fast-failover on HTTP 402 from '%s' (%s): %s",
                log_tag,
                provider.name,
                model_to_use,
                _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
            )
            return "break", None, False, server_error_count

        if status == 404:
            replacement = self._resolve_retired_alias(
                provider=provider,
                model_to_use=model_to_use,
                requested_model=requested_model,
                retired_alias_used=retired_alias_used,
                log_tag=log_tag,
            )
            if replacement:
                return "retry_alias", replacement, False, server_error_count
            provider.mark_model_unavailable(model_to_use, _MODEL_UNAVAILABLE_BACKOFF_S)
            logger.warning(
                "[%s] Fast-failover on HTTP 404 from '%s' (%s): %s",
                log_tag,
                provider.name,
                model_to_use,
                _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
            )
            return "break", None, False, server_error_count

        if 500 <= status < 600:
            next_5xx = server_error_count + 1
            await provider.mark_rate_limited(key_entry, cooldown_seconds=_SERVER_ERROR_KEY_COOLDOWN_S)
            logger.warning(
                "[%s] Upstream HTTP %d from '%s' (%s): %s",
                log_tag,
                status,
                provider.name,
                model_to_use,
                _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
            )
            if next_5xx >= _MAX_5XX_ATTEMPTS_PER_TIER:
                if later_available and self._slow_tier_backoff_s > 0:
                    provider.mark_slow_timeout(self._slow_tier_backoff_s)
                return "break", None, False, next_5xx
            return "continue", None, False, next_5xx

        return "unhandled", None, False, server_error_count

    async def _try_append_fallback_or_sleep(
        self,
        *,
        ordered_plan: list[tuple[int, Provider, str]],
        requested_model: str | None,
        emergency_appended: bool,
        rate_limited_seen: bool,
        retry_sleep_done: bool,
        deadline: float | None,
        loop: asyncio.AbstractEventLoop,
    ) -> tuple[bool, bool, bool]:
        """Append emergency tiers or sleep for soonest rate-limit recovery."""
        if not emergency_appended and self._append_emergency_tiers(ordered_plan, requested_model):
            return True, True, retry_sleep_done

        if rate_limited_seen and not retry_sleep_done and self._rate_limit_retry_wait_s > 0:
            remaining_dl = (deadline - loop.time()) if deadline is not None else _DEFAULT_RECOVERY_REMAINING_S
            if remaining_dl >= _MIN_RECOVERY_REMAINING_S:
                recovery = self._select_rate_limit_recovery(ordered_plan, requested_model, remaining_dl)
                if recovery is not None:
                    wait_s, rec_idx, rec_provider, rec_model = recovery
                    await asyncio.sleep(wait_s)
                    ordered_plan.append((rec_idx, rec_provider, rec_model))
                    return True, emergency_appended, True

        return False, emergency_appended, retry_sleep_done

    async def complete(
        self,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str = "auto",
        temperature: float = 0.25,
        max_tokens: int = 1200,
        requested_model: str | None = None,
        reasoning_effort: str | None = None,
        router_config: RouterModelConfig | None = None,
        total_timeout_s: float | None = None,
    ) -> dict[str, Any] | None:
        self.total_routed += 1
        ordered_plan = self._order_execution_plan(
            self._resolve_execution_plan(router_config, requested_model)
        )
        clean_messages = self._sanitize_messages(messages)
        loop = asyncio.get_running_loop()
        deadline = (loop.time() + total_timeout_s) if total_timeout_s is not None else None

        rate_limited_seen = False
        emergency_appended = False
        retry_sleep_done = False

        pos_idx = 0
        while pos_idx < len(ordered_plan):
            tier_idx, provider, model_to_use = ordered_plan[pos_idx]
            active_now = provider.active_key_count()
            # When a tier has 0 active keys (all cooled), probe at most 1 earliest-cooldown key
            # instead of burning seconds retrying all cooled keys sequentially.
            attempts_left = (
                min(active_now, _MAX_KEY_ATTEMPTS_PER_TIER) if active_now > 0 else (1 if provider.keys else 0)
            )
            tried_key_ids: set[int] = set()
            retired_alias_used = False
            server_error_count = 0
            while attempts_left > 0:
                attempts_left -= 1
                later_available = self._has_available_later_tier(ordered_plan, pos_idx)
                attempt_budget = self._compute_attempt_budget(
                    later_available=later_available,
                    deadline=deadline,
                    loop=loop,
                )
                if attempt_budget is None:
                    return None

                key_entry = await provider.get_next_key(
                    allow_cooldown_fallback=not later_available,
                    exclude_key_ids=tried_key_ids,
                )
                if not key_entry:
                    break
                tried_key_ids.add(key_entry.key_id)

                headers = self._build_request_headers(key_entry, provider)
                payload: dict[str, Any] = {
                    "model": model_to_use,
                    "messages": clean_messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                }
                if tools:
                    payload["tools"] = tools
                    payload["tool_choice"] = tool_choice
                self._inject_reasoning_params(payload, provider, model_to_use, reasoning_effort)

                try:
                    t0 = self._clock()
                    req_timeout = self._build_timeout(attempt_budget)
                    # Enforce hard wall-clock budget because httpx read timeout only guards idle gaps.
                    resp = await asyncio.wait_for(
                        self._client.post(
                            provider.base_url,
                            headers=headers,
                            json=payload,
                            timeout=req_timeout,
                        ),
                        timeout=attempt_budget,
                    )
                    latency_ms = max(0, int(round((self._clock() - t0) * 1000)))

                    if resp.status_code == 200:
                        try:
                            data = resp.json()
                        except ValueError:
                            logger.warning(
                                "[9Router] Invalid JSON on HTTP 200 from '%s' (%s): %s",
                                provider.name,
                                model_to_use,
                                _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
                            )
                            break

                        if not isinstance(data, dict):
                            logger.warning(
                                "[9Router] Unexpected HTTP 200 payload type from '%s' (%s)",
                                provider.name,
                                model_to_use,
                            )
                            break

                        if data.get("error"):
                            err_obj = data["error"]
                            err_msg = (
                                str(err_obj.get("message") or err_obj)
                                if isinstance(err_obj, dict)
                                else str(err_obj)
                            )
                            err_code = err_obj.get("code") if isinstance(err_obj, dict) else None
                            logger.warning(
                                "[9Router] HTTP 200 error payload from '%s' (%s): %s",
                                provider.name,
                                model_to_use,
                                _scrub_secrets(err_msg[:_ERROR_LOG_SNIPPET_LEN]),
                            )
                            if err_code == 429 or "rate limit" in err_msg.lower():
                                rate_limited_seen = True
                                await provider.mark_rate_limited(
                                    key_entry, cooldown_seconds=self._default_rate_limit_cooldown(provider)
                                )
                                continue
                            break

                        choices = data.get("choices")
                        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
                            logger.warning(
                                "[9Router] Missing/empty choices on HTTP 200 from '%s' (%s): %s",
                                provider.name,
                                model_to_use,
                                _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
                            )
                            break

                        await provider.mark_success(key_entry)
                        choice = choices[0]
                        msg = choice.get("message")
                        if not isinstance(msg, dict):
                            msg = {}
                            choice["message"] = msg
                        content = msg.get("content")
                        if isinstance(content, str):
                            msg["content"] = self.strip_thinking_and_cot(content)
                        data["usage"] = self._build_usage_dict(
                            data.get("usage"),
                            clean_messages,
                            str(msg.get("content") or ""),
                        )
                        data["_9router"] = self._build_9router_meta(
                            provider=provider,
                            tier_idx=tier_idx,
                            pos_idx=pos_idx,
                            model_to_use=model_to_use,
                            key_entry=key_entry,
                            latency_ms=latency_ms,
                        )
                        return data

                    if resp.status_code == 400 and "failed_generation" in resp.text:
                        try:
                            err_data = resp.json()
                        except ValueError:
                            err_data = {}
                        failed_gen = (
                            (err_data.get("error") or {}).get("failed_generation", "")
                            if isinstance(err_data, dict)
                            else ""
                        )
                        if failed_gen:
                            rehydrated = self._rehydrate_failed_tool_call(failed_gen)
                            if rehydrated:
                                await provider.mark_success(key_entry)
                                usage = self._build_usage_dict(None, clean_messages, failed_gen)
                                return {
                                    "id": f"chatcmpl-9router-rec-{int(self._clock())}",
                                    "object": "chat.completion",
                                    "created": int(self._clock()),
                                    "model": model_to_use,
                                    "choices": [
                                        {
                                            "index": 0,
                                            "message": {
                                                "role": "assistant",
                                                "content": None,
                                                "tool_calls": rehydrated,
                                            },
                                            "finish_reason": "tool_calls",
                                        }
                                    ],
                                    "usage": usage,
                                    "_9router": self._build_9router_meta(
                                        provider=provider,
                                        tier_idx=tier_idx,
                                        pos_idx=pos_idx,
                                        model_to_use=model_to_use,
                                        key_entry=key_entry,
                                        latency_ms=latency_ms,
                                    ),
                                }

                            cleaned = re.sub(
                                r"<function=.*?>.*?</function>", "", failed_gen, flags=re.DOTALL
                            ).strip()
                            cleaned = re.sub(r"<function=.*", "", cleaned, flags=re.DOTALL).strip()
                            cleaned = self.strip_thinking_and_cot(cleaned)
                            is_json_leak = (
                                (cleaned.startswith("{") and cleaned.endswith("}"))
                                or '"name"' in cleaned
                                or '"arguments"' in cleaned
                                or '"function"' in cleaned
                                or cleaned.startswith("<tool_call")
                            )
                            if cleaned and not is_json_leak:
                                await provider.mark_success(key_entry)
                                usage = self._build_usage_dict(None, clean_messages, cleaned)
                                return {
                                    "id": f"chatcmpl-9router-rec-{int(self._clock())}",
                                    "object": "chat.completion",
                                    "created": int(self._clock()),
                                    "model": model_to_use,
                                    "choices": [
                                        {
                                            "index": 0,
                                            "message": {"role": "assistant", "content": cleaned},
                                            "finish_reason": "stop",
                                        }
                                    ],
                                    "usage": usage,
                                    "_9router": self._build_9router_meta(
                                        provider=provider,
                                        tier_idx=tier_idx,
                                        pos_idx=pos_idx,
                                        model_to_use=model_to_use,
                                        key_entry=key_entry,
                                        latency_ms=latency_ms,
                                    ),
                                }

                    action, new_model, saw_rl, server_error_count = await self._handle_common_http_error(
                        resp=resp,
                        provider=provider,
                        key_entry=key_entry,
                        model_to_use=model_to_use,
                        requested_model=requested_model,
                        retired_alias_used=retired_alias_used,
                        later_available=later_available,
                        server_error_count=server_error_count,
                        log_tag="9Router",
                    )
                    if saw_rl:
                        rate_limited_seen = True
                    if action == "retry_alias" and new_model:
                        retired_alias_used = True
                        attempts_left += 1
                        model_to_use = new_model
                        tried_key_ids.discard(key_entry.key_id)
                        continue
                    if action == "continue":
                        continue
                    if action == "break":
                        break

                    if resp.status_code == 400:
                        logger.warning(
                            "[9Router] Fast-failover on HTTP 400 from '%s' (%s): %s",
                            provider.name,
                            model_to_use,
                            _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
                        )
                        break

                    logger.warning(
                        "[9Router] HTTP %d from '%s' (%s): %s",
                        resp.status_code,
                        provider.name,
                        model_to_use,
                        _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
                    )
                except (TimeoutError, httpx.TimeoutException):
                    logger.warning(
                        "[9Router] Wall-clock timeout (%.2fs) on '%s' (%s), failing over",
                        attempt_budget,
                        provider.name,
                        model_to_use,
                    )
                    if later_available and self._slow_tier_backoff_s > 0:
                        provider.mark_slow_timeout(self._slow_tier_backoff_s)
                    break
                except Exception as exc:
                    logger.warning("[9Router] Transport error on '%s': %s", provider.name, exc)

            if pos_idx < len(ordered_plan) - 1:
                self.total_failovers += 1
            pos_idx += 1

            if pos_idx == len(ordered_plan):
                (
                    should_continue,
                    emergency_appended,
                    retry_sleep_done,
                ) = await self._try_append_fallback_or_sleep(
                    ordered_plan=ordered_plan,
                    requested_model=requested_model,
                    emergency_appended=emergency_appended,
                    rate_limited_seen=rate_limited_seen,
                    retry_sleep_done=retry_sleep_done,
                    deadline=deadline,
                    loop=loop,
                )
                if should_continue:
                    continue

        return None

    async def complete_stream(
        self,
        messages: list[dict[str, Any]],
        *,
        temperature: float = 0.25,
        max_tokens: int = 1200,
        requested_model: str | None = None,
        reasoning_effort: str | None = None,
        router_config: RouterModelConfig | None = None,
        total_timeout_s: float | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream SSE deltas with stream_options.include_usage=True and fast-failover."""
        self.total_routed += 1
        ordered_plan = self._order_execution_plan(
            self._resolve_execution_plan(router_config, requested_model)
        )
        clean_messages = self._sanitize_messages(messages)
        loop = asyncio.get_running_loop()
        deadline = (loop.time() + total_timeout_s) if total_timeout_s is not None else None

        rate_limited_seen = False
        emergency_appended = False
        retry_sleep_done = False

        pos_idx = 0
        while pos_idx < len(ordered_plan):
            tier_idx, provider, model_to_use = ordered_plan[pos_idx]
            active_now = provider.active_key_count()
            # When a tier has 0 active keys (all cooled), probe at most 1 earliest-cooldown key
            # instead of burning seconds retrying all cooled keys sequentially.
            attempts_left = (
                min(active_now, _MAX_KEY_ATTEMPTS_PER_TIER) if active_now > 0 else (1 if provider.keys else 0)
            )
            tried_key_ids: set[int] = set()
            retired_alias_used = False
            server_error_count = 0
            while attempts_left > 0:
                attempts_left -= 1
                later_available = self._has_available_later_tier(ordered_plan, pos_idx)
                attempt_budget = self._compute_attempt_budget(
                    later_available=later_available,
                    deadline=deadline,
                    loop=loop,
                )
                if attempt_budget is None:
                    yield {
                        "type": "error",
                        "detail": "All configured AI providers are currently unavailable.",
                    }
                    return

                key_entry = await provider.get_next_key(
                    allow_cooldown_fallback=not later_available,
                    exclude_key_ids=tried_key_ids,
                )
                if not key_entry:
                    break
                tried_key_ids.add(key_entry.key_id)

                headers = self._build_request_headers(key_entry, provider)
                payload: dict[str, Any] = {
                    "model": model_to_use,
                    "messages": clean_messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": True,
                    "stream_options": {"include_usage": True},
                }
                self._inject_reasoning_params(payload, provider, model_to_use, reasoning_effort)

                t0 = self._clock()
                attempt_deadline = loop.time() + attempt_budget
                stream_timeout = self._build_timeout(attempt_budget)
                stream_ctx = self._client.stream(
                    "POST",
                    provider.base_url,
                    json=payload,
                    headers=headers,
                    timeout=stream_timeout,
                )
                resp: httpx.Response | None = None
                raw_chunks: list[str] = []
                raw_usage: dict[str, Any] | None = None
                emitted_any_delta = False

                try:
                    try:
                        connect_rem = attempt_deadline - loop.time()
                        if connect_rem <= 0.0:
                            raise TimeoutError("Stream wall-clock budget exhausted before connect")
                        resp = await asyncio.wait_for(stream_ctx.__aenter__(), timeout=connect_rem)

                        if resp.status_code != 200:
                            if resp.status_code != 401:
                                read_rem = max(0.05, attempt_deadline - loop.time())
                                with contextlib.suppress(Exception):
                                    await asyncio.wait_for(resp.aread(), timeout=read_rem)

                            (
                                action,
                                new_model,
                                saw_rl,
                                server_error_count,
                            ) = await self._handle_common_http_error(
                                resp=resp,
                                provider=provider,
                                key_entry=key_entry,
                                model_to_use=model_to_use,
                                requested_model=requested_model,
                                retired_alias_used=retired_alias_used,
                                later_available=later_available,
                                server_error_count=server_error_count,
                                log_tag="9Router-Stream",
                            )
                            if saw_rl:
                                rate_limited_seen = True
                            if action == "retry_alias" and new_model:
                                retired_alias_used = True
                                attempts_left += 1
                                model_to_use = new_model
                                tried_key_ids.discard(key_entry.key_id)
                                continue
                            if action == "continue":
                                continue
                            if action == "break":
                                break

                            if resp.status_code == 400:
                                logger.warning(
                                    "[9Router-Stream] Fast-failover on HTTP 400 from '%s' (%s): %s",
                                    provider.name,
                                    model_to_use,
                                    _scrub_secrets(resp.text[:_ERROR_LOG_SNIPPET_LEN]),
                                )
                                break

                            logger.warning(
                                "[9Router-Stream] HTTP %d from '%s', trying next key",
                                resp.status_code,
                                provider.name,
                            )
                            continue

                        inside_think = False
                        active_think_tag: str | None = None
                        pending_buf = ""
                        preamble_buf = ""
                        preamble_resolved = False
                        stream_error_payload = False

                        line_iter = resp.aiter_lines()
                        try:
                            while True:
                                remaining = attempt_deadline - loop.time()
                                if remaining <= 0.0:
                                    raise TimeoutError(
                                        f"Stream wall-clock budget ({attempt_budget:.2f}s) exceeded"
                                    )
                                try:
                                    line = await asyncio.wait_for(line_iter.__anext__(), timeout=remaining)
                                except StopAsyncIteration:
                                    break

                                if not line or not line.startswith("data: "):
                                    continue
                                data_str = line[6:].strip()
                                if data_str == "[DONE]":
                                    break
                                try:
                                    chunk = json.loads(data_str)
                                except ValueError:
                                    continue

                                if not isinstance(chunk, dict):
                                    continue
                                if chunk.get("error") and not emitted_any_delta:
                                    logger.warning(
                                        "[9Router-Stream] Error event on HTTP 200 from '%s' (%s): %s",
                                        provider.name,
                                        model_to_use,
                                        _scrub_secrets(str(chunk["error"])[:_ERROR_LOG_SNIPPET_LEN]),
                                    )
                                    stream_error_payload = True
                                    break

                                if isinstance(chunk.get("usage"), dict):
                                    raw_usage = chunk["usage"]

                                choices = chunk.get("choices")
                                if (
                                    not isinstance(choices, list)
                                    or not choices
                                    or not isinstance(choices[0], dict)
                                ):
                                    continue
                                delta = choices[0].get("delta") or {}
                                if not isinstance(delta, dict):
                                    continue
                                piece = delta.get("content")
                                if not piece or not isinstance(piece, str):
                                    continue

                                raw_chunks.append(piece)
                                pending_buf += piece

                                # Hold back partial angle-bracket tags until complete or clearly plain text
                                emitted, pending_buf, inside_think, active_think_tag = (
                                    _consume_stream_think_stateful(
                                        pending_buf, inside_think, active_think_tag
                                    )
                                )
                                if emitted:
                                    if preamble_resolved:
                                        emitted_any_delta = True
                                        yield {"type": "delta", "text": emitted}
                                    else:
                                        preamble_buf += emitted
                                        ready_text, preamble_buf, preamble_resolved = (
                                            self._flush_stream_preamble(preamble_buf, final=False)
                                        )
                                        if ready_text:
                                            emitted_any_delta = True
                                            yield {"type": "delta", "text": ready_text}
                        finally:
                            aclose_fn = getattr(line_iter, "aclose", None)
                            if callable(aclose_fn):
                                with contextlib.suppress(Exception):
                                    await aclose_fn()

                        if stream_error_payload:
                            break

                        tail_piece = pending_buf if (pending_buf and not inside_think) else ""
                        if not preamble_resolved:
                            final_buf = preamble_buf + tail_piece
                            ready_text, _, _ = self._flush_stream_preamble(final_buf, final=True)
                            if ready_text:
                                emitted_any_delta = True
                                yield {"type": "delta", "text": ready_text}
                        elif tail_piece:
                            cleaned_tail = _THINK_TAG_DANGLING_RE.sub(
                                "",
                                _THINK_TAG_UNCLOSED_RE.sub("", _THINK_TAG_CLOSED_RE.sub("", tail_piece)),
                            )
                            if cleaned_tail:
                                emitted_any_delta = True
                                yield {"type": "delta", "text": cleaned_tail}

                        await provider.mark_success(key_entry)
                        full_raw = "".join(raw_chunks)
                        latency_ms = max(0, int(round((self._clock() - t0) * 1000)))
                        usage = self._build_usage_dict(raw_usage, clean_messages, full_raw)
                        yield {
                            "type": "meta",
                            "usage": usage,
                            "_9router": self._build_9router_meta(
                                provider=provider,
                                tier_idx=tier_idx,
                                pos_idx=pos_idx,
                                model_to_use=model_to_use,
                                key_entry=key_entry,
                                latency_ms=latency_ms,
                            ),
                        }
                        return
                    finally:
                        if resp is not None:
                            with contextlib.suppress(Exception):
                                await stream_ctx.__aexit__(None, None, None)
                except (TimeoutError, httpx.TimeoutException):
                    logger.warning(
                        "[9Router-Stream] Wall-clock timeout (%.2fs) on '%s' (%s), emitted_delta=%s",
                        attempt_budget,
                        provider.name,
                        model_to_use,
                        emitted_any_delta,
                    )
                    if later_available and self._slow_tier_backoff_s > 0:
                        provider.mark_slow_timeout(self._slow_tier_backoff_s)
                    if emitted_any_delta:
                        full_raw = "".join(raw_chunks)
                        latency_ms = max(0, int(round((self._clock() - t0) * 1000)))
                        usage = self._build_usage_dict(raw_usage, clean_messages, full_raw)
                        yield {
                            "type": "meta",
                            "usage": usage,
                            "_9router": self._build_9router_meta(
                                provider=provider,
                                tier_idx=tier_idx,
                                pos_idx=pos_idx,
                                model_to_use=model_to_use,
                                key_entry=key_entry,
                                latency_ms=latency_ms,
                            ),
                        }
                        return
                    break
                except Exception as exc:
                    logger.warning("[9Router-Stream] Transport error on '%s': %s", provider.name, exc)
                    if emitted_any_delta:
                        yield {"type": "error", "detail": "Stream interrupted mid-response."}
                        return

            if pos_idx < len(ordered_plan) - 1:
                self.total_failovers += 1
            pos_idx += 1

            if pos_idx == len(ordered_plan):
                (
                    should_continue,
                    emergency_appended,
                    retry_sleep_done,
                ) = await self._try_append_fallback_or_sleep(
                    ordered_plan=ordered_plan,
                    requested_model=requested_model,
                    emergency_appended=emergency_appended,
                    rate_limited_seen=rate_limited_seen,
                    retry_sleep_done=retry_sleep_done,
                    deadline=deadline,
                    loop=loop,
                )
                if should_continue:
                    continue

        yield {"type": "error", "detail": "All configured AI providers are currently unavailable."}

    def get_status(
        self,
        config: "AiConfigView | RouterModelConfig | None" = None,
    ) -> dict[str, Any]:
        now = self._clock()
        primary_provider = str(getattr(config, "primary_provider", "groq") or "groq")
        rtk_enabled = bool(getattr(config, "rtk_compression_enabled", True))
        model_overrides: dict[str, str] = {}
        if config is not None:
            model_overrides = {
                "groq": getattr(config, "groq_model", "") or "",
                "groq_fallback": getattr(config, "groq_model_fallback", "") or "",
                "orcarouter": getattr(config, "orcarouter_model", "") or "",
                "orcarouter_fallback": getattr(config, "orcarouter_model_fallback", "") or "",
                "openrouter": getattr(config, "openrouter_model", "") or "",
                "openrouter_fallback": getattr(config, "openrouter_model_fallback", "") or "",
            }

        providers_info: dict[str, dict[str, Any]] = {}
        all_keys: list[dict[str, Any]] = []
        for provider in self.providers.values():
            healthy_keys = 0
            cooldown_keys = 0
            dead_keys = 0
            for k in provider.keys:
                is_active = k.is_available(now)
                cooldown_rem = max(0.0, k.available_at - now)
                if k.is_dead:
                    dead_keys += 1
                elif is_active:
                    healthy_keys += 1
                else:
                    cooldown_keys += 1

                all_keys.append(
                    {
                        "provider": provider.name,
                        "keyId": k.key_id,
                        "keyMask": k.masked_key,
                        "active": is_active,
                        "cooldownRemainingSec": round(cooldown_rem, 1),
                        "usageCount": k.usage_count,
                        "failCount": k.fail_count,
                        "rateLimitCount": k.rate_limit_count,
                        "isDead": k.is_dead,
                    }
                )

            resolved_model = model_overrides.get(provider.name) or provider.default_model
            providers_info[provider.name] = {
                "vendor": provider.vendor,
                "model": resolved_model,
                "configuredKeys": len(provider.keys),
                "healthyKeys": healthy_keys,
                "cooldownKeys": cooldown_keys,
                "deadKeys": dead_keys,
                "activeKeys": healthy_keys,
                "totalKeys": len(provider.keys),
                "totalRequests": provider.total_requests,
                "successfulRequests": provider.successful_requests,
            }

        return {
            "primaryProvider": primary_provider,
            "status": "online" if self.has_active_providers else "degraded",
            "totalRouted": self.total_routed,
            "totalFailovers": self.total_failovers,
            "rtkCompression": {
                "enabled": rtk_enabled,
                "totalCompressions": self.rtk.total_compressions,
                "totalCharsSaved": self.rtk.total_chars_saved,
                "estimatedTokensSaved": self.rtk.estimated_tokens_saved,
            },
            "providers": providers_info,
            "keys": all_keys,
        }


_THINK_TAG_NAMES = ("think", "thought", "subconscious_stream", "metacognitive_audit")
_STREAM_OPEN_THINK_RE = re.compile(
    r"<\s*(think|thought|subconscious_stream|metacognitive_audit)(?:\s[^>]*)?>",
    re.IGNORECASE,
)
_STREAM_CLOSE_THINK_ANY_RE = re.compile(
    r"</\s*(?:think|thought|subconscious_stream|metacognitive_audit)\s*>",
    re.IGNORECASE,
)


def _is_potential_partial_open_think_tag(tail: str) -> bool:
    """Return True only if tail '<...' could become an opening reasoning tag in a later chunk."""
    if ">" in tail:
        return False
    after_lt = tail[1:].lstrip().lower()
    if after_lt == "":
        return len(tail) <= 16
    if any(tag.startswith(after_lt) for tag in _THINK_TAG_NAMES):
        return True
    if any(re.match(rf"^{tag}\s", after_lt) for tag in _THINK_TAG_NAMES) and len(tail) <= 256:
        return True
    return False


def _consume_stream_think_stateful(
    buffer: str,
    inside_think: bool,
    active_tag: str | None = None,
) -> tuple[str, str, bool, str | None]:
    """Filter hidden reasoning tags (including attributes) incrementally during SSE streaming."""
    out: list[str] = []
    idx = 0

    while idx < len(buffer):
        if inside_think:
            close_re = (
                re.compile(rf"</\s*{re.escape(active_tag)}\s*>", re.IGNORECASE)
                if active_tag
                else _STREAM_CLOSE_THINK_ANY_RE
            )
            close_match = close_re.search(buffer, idx)
            if close_match is None:
                lt_pos = buffer.rfind("<", idx)
                if lt_pos != -1 and (len(buffer) - lt_pos) <= 32 and ">" not in buffer[lt_pos:]:
                    return "".join(out), buffer[lt_pos:], True, active_tag
                return "".join(out), "", True, active_tag
            idx = close_match.end()
            inside_think = False
            active_tag = None
            continue

        open_match = _STREAM_OPEN_THINK_RE.search(buffer, idx)
        if open_match is not None:
            if open_match.start() > idx:
                out.append(buffer[idx : open_match.start()])
            idx = open_match.end()
            inside_think = True
            active_tag = open_match.group(1).lower()
            continue

        lt_pos = buffer.rfind("<", idx)
        if lt_pos != -1 and _is_potential_partial_open_think_tag(buffer[lt_pos:]):
            if lt_pos > idx:
                out.append(buffer[idx:lt_pos])
            return "".join(out), buffer[lt_pos:], False, None

        out.append(buffer[idx:])
        return "".join(out), "", False, None

    return "".join(out), "", inside_think, active_tag


def _consume_stream_think_filter(buffer: str, inside_think: bool) -> tuple[str, str, bool]:
    """Stateless 2-arg wrapper preserving the existing filter signature."""
    emitted, remaining, next_inside, _ = _consume_stream_think_stateful(buffer, inside_think, None)
    return emitted, remaining, next_inside
