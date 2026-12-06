import ipaddress
import os
import re
from urllib.parse import quote_plus, urlsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_KEY_SPLIT_RE = re.compile(r"[\r\n,]+")


def _strip_matching_quotes(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ('"', "'"):
        return cleaned[1:-1].strip()
    return cleaned


def _split_key_entries(raw: str) -> list[str]:
    cleaned = raw.strip()
    if not cleaned:
        return []
    # Only strip outer quotes when the interior does not contain the same outer quote character.
    if (
        len(cleaned) >= 2
        and cleaned[0] == cleaned[-1]
        and cleaned[0] in ('"', "'")
        and cleaned[0] not in cleaned[1:-1]
    ):
        cleaned = cleaned[1:-1].strip()
    entries: list[str] = []
    for part in _KEY_SPLIT_RE.split(cleaned):
        token = _strip_matching_quotes(part)
        if token:
            entries.append(token)
    return entries


def _collect_provider_keys(
    explicit_values: list[str],
    env_prefix: str,
    *,
    skip_exact_env: bool = False,
) -> list[str]:
    """Combine explicit key fields with dynamically discovered env vars in natural numeric order."""
    vendor_prefix = env_prefix[:-8] if env_prefix.endswith("_API_KEY") else env_prefix
    plural_api_keys = f"{env_prefix}S"
    plural_vendor_keys = f"{vendor_prefix}_KEYS"
    numbered_re = re.compile(rf"^{re.escape(env_prefix)}_(\d+)$")

    def _sort_key(name: str) -> tuple[int, int, str]:
        if name == env_prefix:
            return (0, 0, name)
        m = numbered_re.fullmatch(name)
        if m:
            return (1, int(m.group(1)), name)
        if name == plural_api_keys:
            return (2, 0, name)
        if name == plural_vendor_keys:
            return (2, 1, name)
        return (3, 0, name)

    candidates: list[str] = []
    for raw in explicit_values:
        if raw:
            candidates.extend(_split_key_entries(raw))

    matched_names: list[str] = []
    for key_name in os.environ:
        if key_name == env_prefix:
            if not skip_exact_env:
                matched_names.append(key_name)
        elif key_name in (plural_api_keys, plural_vendor_keys) or key_name.startswith(f"{env_prefix}_"):
            matched_names.append(key_name)

    for key_name in sorted(matched_names, key=_sort_key):
        val = os.environ.get(key_name, "")
        if val:
            candidates.extend(_split_key_entries(val))

    seen: set[str] = set()
    result: list[str] = []
    for item in candidates:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _validate_service_url(value: str, *, allowed_schemes: tuple[str, ...]) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Service URL must not be blank")
    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    if scheme not in allowed_schemes:
        allowed_list = ", ".join(allowed_schemes)
        raise ValueError(f"URL scheme must be one of: {allowed_list}")
    if not parsed.hostname:
        raise ValueError("URL must include a valid hostname")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URL must not embed userinfo credentials")
    return cleaned


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        extra="ignore",
        case_sensitive=True,
    )

    PORT: int = Field(default=8000, alias="PORT")

    # PostgreSQL 18.7 connection settings
    POSTGRES_DB: str = Field(default="hust_power", alias="POSTGRES_DB")
    POSTGRES_USER: str = Field(default="hust_power", alias="POSTGRES_USER")
    POSTGRES_PASSWORD: str = Field(default="", alias="POSTGRES_PASSWORD", repr=False)
    DB_HOST: str = Field(default="db", alias="DB_HOST")
    DB_PORT: int = Field(default=5432, alias="DB_PORT")

    # Spring Boot domain microservice
    BACKEND_BASE_URL: str = Field(default="http://backend:8080", alias="BACKEND_BASE_URL")

    # Zero-Trust JWT & Gateway settings
    HUST_POWER_AUTH_SECRET: str = Field(default="", alias="HUST_POWER_AUTH_SECRET", repr=False)
    HUST_POWER_JWT_ISSUER: str = Field(default="hust-power", alias="HUST_POWER_JWT_ISSUER")
    HUST_POWER_PUBLIC_URL: str = Field(default="http://localhost:3000", alias="HUST_POWER_PUBLIC_URL")
    HUST_POWER_CORS_ALLOWED_ORIGINS: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
        alias="HUST_POWER_CORS_ALLOWED_ORIGINS",
    )
    HUST_POWER_DEMO_SEED_AUTH_ENABLED: bool = Field(
        default=False,
        alias="HUST_POWER_DEMO_SEED_AUTH_ENABLED",
    )
    HUST_POWER_MAX_RESTOCK_DELTA: int = Field(
        default=50,
        ge=1,
        le=500,
        alias="HUST_POWER_MAX_RESTOCK_DELTA",
    )
    HUST_POWER_INTERNAL_PROXIES: str = Field(
        default="127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1/128,fc00::/7",
        alias="HUST_POWER_INTERNAL_PROXIES",
    )

    # 9Router Groq Multi-Key Pool (additional keys discovered dynamically from env)
    GROQ_API_KEY: str = Field(default="", alias="GROQ_API_KEY", repr=False)
    GROQ_MODEL: str = Field(default="openai/gpt-oss-120b", alias="GROQ_MODEL")
    GROQ_MODEL_FALLBACK: str = Field(default="qwen/qwen3.8-27b", alias="GROQ_MODEL_FALLBACK")
    GROQ_API_URL: str = Field(
        default="https://api.groq.com/openai/v1/chat/completions",
        alias="GROQ_API_URL",
    )

    # 9Router OpenRouter Multi-Key Pool (additional keys discovered dynamically from env)
    OPENROUTER_API_KEY: str = Field(default="", alias="OPENROUTER_API_KEY", repr=False)
    OPENROUTER_MODEL: str = Field(
        default="nvidia/nemotron-3-ultra-550b-a55b:free",
        alias="OPENROUTER_MODEL",
    )
    OPENROUTER_MODEL_FALLBACK: str = Field(
        default="nvidia/nemotron-3-super-120b-a12b:free",
        alias="OPENROUTER_MODEL_FALLBACK",
    )
    OPENROUTER_API_URL: str = Field(
        default="https://openrouter.ai/api/v1/chat/completions",
        alias="OPENROUTER_API_URL",
    )

    # 9Router OrcaRouter Multi-Key Pool (additional keys discovered dynamically from env)
    ORCAROUTER_API_KEY: str = Field(default="", alias="ORCAROUTER_API_KEY", repr=False)
    ORCAROUTER_MODEL: str = Field(
        default="deepseek/deepseek-v4-flash-free",
        alias="ORCAROUTER_MODEL",
    )
    ORCAROUTER_MODEL_FALLBACK: str = Field(
        default="tencent/hy4-preview-free",
        alias="ORCAROUTER_MODEL_FALLBACK",
    )
    ORCAROUTER_API_URL: str = Field(
        default="https://api.orcarouter.ai/v1/chat/completions",
        alias="ORCAROUTER_API_URL",
    )

    GROQ_REASONING_EFFORT_DEFAULT: str = Field(
        default="medium",
        alias="GROQ_REASONING_EFFORT_DEFAULT",
    )

    # Operational constants
    APP_TIMEZONE: str = Field(default="Asia/Ho_Chi_Minh", alias="APP_TIMEZONE")
    PENDING_ACTION_TTL_SECONDS: int = Field(default=300, alias="PENDING_ACTION_TTL_SECONDS")
    ADMIN_RATE_LIMIT_RPM: int = Field(default=120, alias="ADMIN_RATE_LIMIT_RPM")

    @field_validator("BACKEND_BASE_URL", "HUST_POWER_PUBLIC_URL")
    @classmethod
    def _validate_http_or_https_url(cls, value: str) -> str:
        return _validate_service_url(value, allowed_schemes=("http", "https"))

    @field_validator("GROQ_API_URL", "OPENROUTER_API_URL", "ORCAROUTER_API_URL")
    @classmethod
    def _validate_https_only_url(cls, value: str) -> str:
        return _validate_service_url(value, allowed_schemes=("https",))

    @property
    def trusted_proxy_networks(
        self,
    ) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
        networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
        for raw_cidr in self.HUST_POWER_INTERNAL_PROXIES.split(","):
            cleaned = raw_cidr.strip()
            if not cleaned:
                continue
            try:
                networks.append(ipaddress.ip_network(cleaned, strict=False))
            except ValueError:
                continue
        return tuple(networks)

    @property
    def database_url(self) -> str:
        user = quote_plus(self.POSTGRES_USER)
        password = quote_plus(self.POSTGRES_PASSWORD)
        return f"postgresql://{user}:{password}@{self.DB_HOST}:{self.DB_PORT}/{self.POSTGRES_DB}"

    @property
    def cors_allowed_origins(self) -> list[str]:
        origins: list[str] = []
        for item in self.HUST_POWER_CORS_ALLOWED_ORIGINS.split(","):
            cleaned = item.strip()
            if cleaned and cleaned != "*":
                origins.append(cleaned)
        return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]

    @property
    def groq_keys(self) -> list[str]:
        return _collect_provider_keys(
            [self.GROQ_API_KEY],
            "GROQ_API_KEY",
            skip_exact_env="GROQ_API_KEY" in self.model_fields_set,
        )

    @property
    def openrouter_keys(self) -> list[str]:
        return _collect_provider_keys(
            [self.OPENROUTER_API_KEY],
            "OPENROUTER_API_KEY",
            skip_exact_env="OPENROUTER_API_KEY" in self.model_fields_set,
        )

    @property
    def orcarouter_keys(self) -> list[str]:
        return _collect_provider_keys(
            [self.ORCAROUTER_API_KEY],
            "ORCAROUTER_API_KEY",
            skip_exact_env="ORCAROUTER_API_KEY" in self.model_fields_set,
        )


settings = Settings()
