"""Runtime configuration for vision-service loaded from environment variables."""

from typing import Literal
from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_PATH_BY_FIELD: dict[str, str] = {
    "VISION_DEMO_VIDEO_PATH": "/assets/airc_smartclass_029_03m32s_05m28s.mp4",
    "VISION_MODEL_PATH": "/assets/dfine_n_coco/model.onnx",
    "VISION_CALIBRATION_PATH": "calibration/d4_201.yaml",
}


def _validate_http_url(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("URL must not be blank")
    parsed = urlsplit(cleaned)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("URL scheme must be http or https")
    if not parsed.hostname:
        raise ValueError("URL must include a valid hostname")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URL must not embed userinfo credentials")
    return cleaned.rstrip("/")


class Settings(BaseSettings):
    """Typed environment settings; secrets and RTSP URLs are excluded from repr."""

    model_config = SettingsConfigDict(
        extra="ignore",
        case_sensitive=True,
    )

    PORT: int = Field(default=8002, ge=1, le=65535, alias="PORT")
    BACKEND_BASE_URL: str = Field(default="http://backend:8080", alias="BACKEND_BASE_URL")
    HUST_POWER_VISION_SECRET: str = Field(
        default="",
        validation_alias=AliasChoices("HUST_POWER_VISION_SECRET", "HUST_POWER_VISION_HMAC_SECRET"),
        repr=False,
    )

    VISION_SOURCE_KIND: str = Field(default="DEMO", alias="VISION_SOURCE_KIND")
    VISION_CAMERA_CODE: str = Field(default="CAM-D4-201", alias="VISION_CAMERA_CODE")
    VISION_DEMO_VIDEO_PATH: str = Field(
        default=_DEFAULT_PATH_BY_FIELD["VISION_DEMO_VIDEO_PATH"],
        alias="VISION_DEMO_VIDEO_PATH",
    )
    VISION_MODEL_PATH: str = Field(
        default=_DEFAULT_PATH_BY_FIELD["VISION_MODEL_PATH"],
        alias="VISION_MODEL_PATH",
    )
    VISION_CALIBRATION_PATH: str = Field(
        default=_DEFAULT_PATH_BY_FIELD["VISION_CALIBRATION_PATH"],
        alias="VISION_CALIBRATION_PATH",
    )
    VISION_DETECTOR_MODE: Literal["auto", "onnx", "fake"] = Field(
        default="auto",
        alias="VISION_DETECTOR_MODE",
    )
    VISION_RTSP_URL: str = Field(default="", alias="VISION_RTSP_URL", repr=False)

    VISION_LOOP_DURATION_MS: int = Field(default=116000, ge=1000, alias="VISION_LOOP_DURATION_MS")
    VISION_HEARTBEAT_INTERVAL_SEC: float = Field(
        default=5.0,
        ge=1.0,
        le=60.0,
        alias="VISION_HEARTBEAT_INTERVAL_SEC",
    )
    VISION_SAMPLE_INTERVAL_SEC: float = Field(
        default=0.5,
        ge=0.1,
        le=10.0,
        alias="VISION_SAMPLE_INTERVAL_SEC",
    )
    VISION_HMAC_MAX_SKEW_SECONDS: int = Field(
        default=30,
        ge=5,
        le=300,
        alias="VISION_HMAC_MAX_SKEW_SECONDS",
    )
    VISION_STREAM_CHUNK_BYTES: int = Field(
        default=262144,
        ge=4096,
        le=4194304,
        alias="VISION_STREAM_CHUNK_BYTES",
    )
    VISION_BACKGROUND_LOOP_ENABLED: bool = Field(
        default=True,
        alias="VISION_BACKGROUND_LOOP_ENABLED",
    )

    @field_validator(
        "VISION_DEMO_VIDEO_PATH",
        "VISION_MODEL_PATH",
        "VISION_CALIBRATION_PATH",
        mode="before",
    )
    @classmethod
    def _fallback_blank_paths(cls, value: object, info: ValidationInfo) -> str:
        field_name = info.field_name or ""
        default_value = _DEFAULT_PATH_BY_FIELD[field_name]
        if value is None:
            return default_value
        cleaned = str(value).strip()
        return cleaned if cleaned else default_value

    @field_validator("BACKEND_BASE_URL")
    @classmethod
    def _validate_backend_url(cls, value: str) -> str:
        return _validate_http_url(value)

    @field_validator("VISION_SOURCE_KIND")
    @classmethod
    def _normalize_source_kind(cls, value: str) -> str:
        cleaned = value.strip().upper()
        if not cleaned:
            raise ValueError("VISION_SOURCE_KIND must not be blank")
        return cleaned


settings = Settings()
