"""Shared fixtures and helpers for ai-service tests."""

import base64
import hashlib
import hmac
import json
import time
import uuid
from typing import Any

import pytest

from app.core.rate_limiter import rate_limiter
from app.core.security import AiPrincipal
from app.services.config_service import AiConfigView, config_service

TEST_AUTH_SECRET = "test-hust-power-secret-key-at-least-32-chars"
TEST_JWT_ISSUER = "hust-power"


def _b64url_nopad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def mint_hs256_jwt(
    *,
    sub: str = "20235768",
    role: str = "ROLE_STUDENT",
    ver: int = 1,
    claim_type: str = "access",
    issuer: str = TEST_JWT_ISSUER,
    secret: str = TEST_AUTH_SECRET,
    exp_offset_sec: int = 3600,
    student_code: str | None = "20235768",
    counter_code: str | None = None,
    must_set_password: bool = False,
    am: str = "account",
) -> str:
    """Mint an unpadded HS256 JWT identical to Java TokenService."""
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict[str, Any] = {
        "iss": issuer,
        "sub": sub,
        "iat": now,
        "exp": now + exp_offset_sec,
        "jti": str(uuid.uuid4()),
        "role": role,
        "ver": ver,
        "type": claim_type,
        "counterCode": counter_code,
        "studentCode": student_code,
        "displayName": sub,
        "mustSetPassword": must_set_password,
        "seq": 1,
        "am": am,
    }
    h_seg = _b64url_nopad(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_seg = _b64url_nopad(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_seg}.{p_seg}".encode("ascii")
    key = hashlib.sha256(secret.encode("utf-8")).digest()
    sig = hmac.new(key, signing_input, hashlib.sha256).digest()
    return f"{h_seg}.{p_seg}.{_b64url_nopad(sig)}"


@pytest.fixture(autouse=True)
def reset_globals() -> None:
    rate_limiter.reset()
    config_service.invalidate()


@pytest.fixture
def student_principal() -> AiPrincipal:
    return AiPrincipal(
        user_id=10,
        username="20235768",
        role="ROLE_STUDENT",
        student_code="20235768",
        display_name="Student Test",
        must_set_password=False,
        token_version=1,
        raw_token="dummy-student-jwt",
        auth_source="bearer",
    )


@pytest.fixture
def staff_principal() -> AiPrincipal:
    return AiPrincipal(
        user_id=2,
        username="staff_d9",
        role="ROLE_STAFF",
        counter_code="D9-T1",
        display_name="Staff D9",
        must_set_password=False,
        token_version=1,
        raw_token="dummy-staff-jwt",
        auth_source="bearer",
    )


@pytest.fixture
def admin_principal() -> AiPrincipal:
    return AiPrincipal(
        user_id=1,
        username="admin_hust",
        role="ROLE_ADMIN",
        display_name="Admin HUST",
        must_set_password=False,
        token_version=1,
        raw_token="dummy-admin-jwt",
        auth_source="bearer",
    )


@pytest.fixture
def default_ai_config() -> AiConfigView:
    return AiConfigView()
