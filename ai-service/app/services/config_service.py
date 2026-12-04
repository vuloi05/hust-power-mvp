"""Singleton ai_config service with 15s TTL cache and instant admin invalidation."""

import asyncio
import logging
import time
from collections.abc import Callable
from datetime import datetime
from typing import Any, Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator

from app.config import settings
from app.core.db import get_db_dict_cursor
from app.core.llm_router import RouterModelConfig

logger = logging.getLogger("app.services.config_service")

_MODEL_FIELDS = (
    "groq_model",
    "groq_model_fallback",
    "openrouter_model",
    "openrouter_model_fallback",
    "orcarouter_model",
    "orcarouter_model_fallback",
)


def _strip_non_blank_model_name(value: Any) -> Any:
    """Strip surrounding whitespace and reject blank or NUL-containing model IDs."""
    if value is None:
        return None
    if isinstance(value, str):
        if "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Model name must not be blank")
        return cleaned
    return value


def _normalize_optional_notes(value: Any) -> Any:
    """Reject NUL bytes and collapse whitespace-only notes to None."""
    if value is None:
        return None
    if isinstance(value, str):
        if "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        return value.strip() or None
    return value


class AiConfigView(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    primary_provider: Literal["groq", "openrouter", "orcarouter"] = Field(
        default="groq",
        serialization_alias="primaryProvider",
    )
    groq_model: str = Field(
        default="openai/gpt-oss-120b",
        min_length=1,
        max_length=120,
        serialization_alias="groqModel",
    )
    groq_model_fallback: str = Field(
        default="qwen/qwen3.8-27b",
        min_length=1,
        max_length=120,
        serialization_alias="groqFallbackModel",
        validation_alias=AliasChoices("groqFallbackModel", "groqModelFallback", "groq_model_fallback"),
    )
    openrouter_model: str = Field(
        default="nvidia/nemotron-3-ultra-550b-a55b:free",
        min_length=1,
        max_length=120,
        serialization_alias="openrouterModel",
        validation_alias=AliasChoices("openrouterModel", "openrouter_model"),
    )
    openrouter_model_fallback: str = Field(
        default="nvidia/nemotron-3-super-120b-a12b:free",
        min_length=1,
        max_length=120,
        serialization_alias="openrouterFallbackModel",
        validation_alias=AliasChoices(
            "openrouterFallbackModel",
            "openrouterModelFallback",
            "openrouter_model_fallback",
        ),
    )
    orcarouter_model: str = Field(
        default="deepseek/deepseek-v4-flash-free",
        min_length=1,
        max_length=120,
        serialization_alias="orcarouterModel",
        validation_alias=AliasChoices("orcarouterModel", "orcarouter_model"),
    )
    orcarouter_model_fallback: str = Field(
        default="tencent/hy4-preview-free",
        min_length=1,
        max_length=120,
        serialization_alias="orcarouterFallbackModel",
        validation_alias=AliasChoices(
            "orcarouterFallbackModel",
            "orcarouterModelFallback",
            "orcarouter_model_fallback",
        ),
    )
    reasoning_effort: Literal["low", "medium", "high"] = Field(
        default="medium",
        serialization_alias="reasoningEffort",
    )
    temperature: float = Field(default=0.25, ge=0.0, le=1.5)
    max_tokens: int = Field(default=1200, ge=128, le=8192, serialization_alias="maxTokens")
    max_tool_steps: int = Field(default=6, ge=1, le=12, serialization_alias="maxToolSteps")
    guest_chat_enabled: bool = Field(default=False, serialization_alias="guestChatEnabled")
    student_auto_tools_enabled: bool = Field(default=True, serialization_alias="studentAutoToolsEnabled")
    rtk_compression_enabled: bool = Field(default=True, serialization_alias="rtkCompressionEnabled")
    rate_limit_rpm_anonymous: int = Field(
        default=15, ge=1, le=1000, serialization_alias="rateLimitRpmAnonymous"
    )
    rate_limit_rpm_student: int = Field(default=40, ge=1, le=1000, serialization_alias="rateLimitRpmStudent")
    rate_limit_rpm_staff: int = Field(default=80, ge=1, le=1000, serialization_alias="rateLimitRpmStaff")
    custom_system_notes: str | None = Field(
        default=None, max_length=4000, serialization_alias="customSystemNotes"
    )
    updated_by: str | None = Field(default=None, serialization_alias="updatedBy")
    updated_at: datetime | None = Field(default=None, serialization_alias="updatedAt")

    @field_validator(*_MODEL_FIELDS, mode="before")
    @classmethod
    def _validate_model_names(cls, value: Any) -> Any:
        return _strip_non_blank_model_name(value)

    @field_validator("custom_system_notes", mode="before")
    @classmethod
    def _validate_custom_notes(cls, value: Any) -> Any:
        return _normalize_optional_notes(value)

    @property
    def active_primary_model(self) -> str:
        if self.primary_provider == "orcarouter":
            return self.orcarouter_model
        if self.primary_provider == "openrouter":
            return self.openrouter_model
        return self.groq_model

    def to_router_config(self) -> RouterModelConfig:
        return RouterModelConfig(
            primary_provider=self.primary_provider,
            groq_model=self.groq_model,
            groq_model_fallback=self.groq_model_fallback,
            openrouter_model=self.openrouter_model,
            openrouter_model_fallback=self.openrouter_model_fallback,
            orcarouter_model=self.orcarouter_model,
            orcarouter_model_fallback=self.orcarouter_model_fallback,
            reasoning_effort=self.reasoning_effort,
        )


class AiConfigUpdateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    primary_provider: Literal["groq", "openrouter", "orcarouter"] | None = Field(
        default=None,
        validation_alias=AliasChoices("primaryProvider", "primary_provider"),
    )
    groq_model: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices("groqModel", "groq_model"),
    )
    groq_model_fallback: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices("groqFallbackModel", "groqModelFallback", "groq_model_fallback"),
    )
    openrouter_model: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices("openrouterModel", "openrouter_model"),
    )
    openrouter_model_fallback: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices(
            "openrouterFallbackModel",
            "openrouterModelFallback",
            "openrouter_model_fallback",
        ),
    )
    orcarouter_model: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices("orcarouterModel", "orcarouter_model"),
    )
    orcarouter_model_fallback: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        validation_alias=AliasChoices(
            "orcarouterFallbackModel",
            "orcarouterModelFallback",
            "orcarouter_model_fallback",
        ),
    )
    reasoning_effort: Literal["low", "medium", "high"] | None = Field(
        default=None,
        validation_alias=AliasChoices("reasoningEffort", "reasoning_effort"),
    )
    temperature: float | None = Field(default=None, ge=0.0, le=1.5)
    max_tokens: int | None = Field(
        default=None,
        ge=128,
        le=8192,
        validation_alias=AliasChoices("maxTokens", "max_tokens"),
    )
    max_tool_steps: int | None = Field(
        default=None,
        ge=1,
        le=12,
        validation_alias=AliasChoices("maxToolSteps", "max_tool_steps"),
    )
    guest_chat_enabled: bool | None = Field(
        default=None,
        validation_alias=AliasChoices("guestChatEnabled", "guest_chat_enabled"),
    )
    student_auto_tools_enabled: bool | None = Field(
        default=None,
        validation_alias=AliasChoices("studentAutoToolsEnabled", "student_auto_tools_enabled"),
    )
    rtk_compression_enabled: bool | None = Field(
        default=None,
        validation_alias=AliasChoices("rtkCompressionEnabled", "rtk_compression_enabled"),
    )
    rate_limit_rpm_anonymous: int | None = Field(
        default=None,
        ge=1,
        le=1000,
        validation_alias=AliasChoices("rateLimitRpmAnonymous", "rate_limit_rpm_anonymous"),
    )
    rate_limit_rpm_student: int | None = Field(
        default=None,
        ge=1,
        le=1000,
        validation_alias=AliasChoices("rateLimitRpmStudent", "rate_limit_rpm_student"),
    )
    rate_limit_rpm_staff: int | None = Field(
        default=None,
        ge=1,
        le=1000,
        validation_alias=AliasChoices("rateLimitRpmStaff", "rate_limit_rpm_staff"),
    )
    custom_system_notes: str | None = Field(
        default=None,
        max_length=4000,
        validation_alias=AliasChoices("customSystemNotes", "custom_system_notes"),
    )

    @field_validator(*_MODEL_FIELDS, mode="before")
    @classmethod
    def _validate_model_names(cls, value: Any) -> Any:
        # Validate before Field(min_length=1) so whitespace-only payloads return 400 VALIDATION_ERROR.
        return _strip_non_blank_model_name(value)

    @field_validator("custom_system_notes", mode="before")
    @classmethod
    def _validate_custom_notes(cls, value: Any) -> Any:
        return _normalize_optional_notes(value)


class ConfigService:
    """Manages singleton ai_config row with short TTL caching."""

    CACHE_TTL_SECONDS = 15.0

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._clock: Callable[[], float] = clock or time.monotonic
        self._cached: AiConfigView | None = None
        self._cached_at: float = 0.0
        self._lock = asyncio.Lock()

    @staticmethod
    def default_config() -> AiConfigView:
        raw_effort = settings.GROQ_REASONING_EFFORT_DEFAULT.lower().strip()
        effort: Literal["low", "medium", "high"]
        if raw_effort == "low":
            effort = "low"
        elif raw_effort == "high":
            effort = "high"
        else:
            effort = "medium"
        return AiConfigView(
            primary_provider="groq",
            groq_model=settings.GROQ_MODEL,
            groq_model_fallback=settings.GROQ_MODEL_FALLBACK,
            openrouter_model=settings.OPENROUTER_MODEL,
            openrouter_model_fallback=settings.OPENROUTER_MODEL_FALLBACK,
            orcarouter_model=settings.ORCAROUTER_MODEL,
            orcarouter_model_fallback=settings.ORCAROUTER_MODEL_FALLBACK,
            reasoning_effort=effort,
        )

    def invalidate(self) -> None:
        self._cached = None
        self._cached_at = 0.0

    async def _load_config_unlocked(self, *, force_refresh: bool = False) -> AiConfigView:
        now = self._clock()
        if (
            not force_refresh
            and self._cached is not None
            and (now - self._cached_at) < self.CACHE_TTL_SECONDS
        ):
            return self._cached
        try:
            async with get_db_dict_cursor() as cur:
                await cur.execute(
                    """
                    SELECT
                        primary_provider, groq_model, groq_model_fallback,
                        openrouter_model, openrouter_model_fallback,
                        orcarouter_model, orcarouter_model_fallback,
                        reasoning_effort, temperature, max_tokens, max_tool_steps,
                        guest_chat_enabled, student_auto_tools_enabled,
                        rtk_compression_enabled, rate_limit_rpm_anonymous,
                        rate_limit_rpm_student, rate_limit_rpm_staff,
                        custom_system_notes, updated_by, updated_at
                    FROM ai_config
                    WHERE id = 1
                    """
                )
                row = await cur.fetchone()
                if row:
                    cfg = AiConfigView.model_validate(row)
                    self._cached = cfg
                    self._cached_at = self._clock()
                    return cfg
        except Exception as exc:
            logger.warning("[ConfigService] DB read failed, using cached/default config: %s", exc)
            if self._cached is not None:
                return self._cached

        fallback = self.default_config()
        self._cached = fallback
        self._cached_at = self._clock()
        return fallback

    async def get_config(self, *, force_refresh: bool = False) -> AiConfigView:
        now = self._clock()
        if (
            not force_refresh
            and self._cached is not None
            and (now - self._cached_at) < self.CACHE_TTL_SECONDS
        ):
            return self._cached

        async with self._lock:
            return await self._load_config_unlocked(force_refresh=force_refresh)

    async def update_config(self, patch: AiConfigUpdateRequest, *, updated_by: str) -> AiConfigView:
        async with self._lock:
            current = await self._load_config_unlocked(force_refresh=True)
            updates = patch.model_dump(exclude_unset=True)
            merged_data = current.model_dump()
            for key, value in updates.items():
                if value is not None or key == "custom_system_notes":
                    if isinstance(value, str):
                        value = value.strip() or None if key == "custom_system_notes" else value.strip()
                    merged_data[key] = value

            validated = AiConfigView.model_validate(merged_data)
            async with get_db_dict_cursor() as cur:
                await cur.execute(
                    """
                    UPDATE ai_config
                    SET
                        primary_provider = %s,
                        groq_model = %s,
                        groq_model_fallback = %s,
                        openrouter_model = %s,
                        openrouter_model_fallback = %s,
                        orcarouter_model = %s,
                        orcarouter_model_fallback = %s,
                        reasoning_effort = %s,
                        temperature = %s,
                        max_tokens = %s,
                        max_tool_steps = %s,
                        guest_chat_enabled = %s,
                        student_auto_tools_enabled = %s,
                        rtk_compression_enabled = %s,
                        rate_limit_rpm_anonymous = %s,
                        rate_limit_rpm_student = %s,
                        rate_limit_rpm_staff = %s,
                        custom_system_notes = %s,
                        updated_by = %s,
                        updated_at = NOW()
                    WHERE id = 1
                    RETURNING
                        primary_provider, groq_model, groq_model_fallback,
                        openrouter_model, openrouter_model_fallback,
                        orcarouter_model, orcarouter_model_fallback,
                        reasoning_effort, temperature, max_tokens, max_tool_steps,
                        guest_chat_enabled, student_auto_tools_enabled,
                        rtk_compression_enabled, rate_limit_rpm_anonymous,
                        rate_limit_rpm_student, rate_limit_rpm_staff,
                        custom_system_notes, updated_by, updated_at
                    """,
                    (
                        validated.primary_provider,
                        validated.groq_model,
                        validated.groq_model_fallback,
                        validated.openrouter_model,
                        validated.openrouter_model_fallback,
                        validated.orcarouter_model,
                        validated.orcarouter_model_fallback,
                        validated.reasoning_effort,
                        validated.temperature,
                        validated.max_tokens,
                        validated.max_tool_steps,
                        validated.guest_chat_enabled,
                        validated.student_auto_tools_enabled,
                        validated.rtk_compression_enabled,
                        validated.rate_limit_rpm_anonymous,
                        validated.rate_limit_rpm_student,
                        validated.rate_limit_rpm_staff,
                        validated.custom_system_notes,
                        updated_by,
                    ),
                )
                row = await cur.fetchone()

            self.invalidate()
            if row:
                cfg = AiConfigView.model_validate(row)
                self._cached = cfg
                self._cached_at = self._clock()
                return cfg
            return validated


config_service = ConfigService()
