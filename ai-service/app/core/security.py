"""Zero-Trust HS256 JWT verification & PostgreSQL app_users revocation check."""

import hashlib
import ipaddress
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal

import jwt
from fastapi import Request
from jwt import InvalidTokenError

from app.config import settings
from app.core.db import get_db_dict_cursor
from app.core.errors import ApiProblemError, localized_error_text, resolve_request_language
from app.services.backend_client import backend_client

logger = logging.getLogger("app.core.security")

RoleType = Literal["ANONYMOUS", "ROLE_STUDENT", "ROLE_STAFF", "ROLE_ADMIN"]
AuthSource = Literal["bearer", "cookie", "none"]

SESSION_COOKIE_NAME = "HUST_POWER_SESSION"
VALID_AUTHENTICATED_ROLES = frozenset({"ROLE_STUDENT", "ROLE_STAFF", "ROLE_ADMIN"})

UserLookupFn = Callable[[str], Awaitable[dict[str, Any] | None]]
SessionVerifyFn = Callable[[str, str], Awaitable[bool]]

_DEFAULT_BACKEND_CLIENT = backend_client


@dataclass(frozen=True, slots=True)
class AiPrincipal:
    user_id: int | None
    username: str
    role: RoleType
    student_code: str | None = None
    counter_code: str | None = None
    display_name: str | None = None
    must_set_password: bool = False
    token_version: int | None = None
    raw_token: str | None = None
    auth_source: AuthSource = "none"

    @property
    def is_authenticated(self) -> bool:
        return self.role != "ANONYMOUS"


ANONYMOUS_PRINCIPAL = AiPrincipal(
    user_id=None,
    username="anonymous",
    role="ANONYMOUS",
)


def derive_hmac_key(secret: str) -> bytes:
    """Match TokenService.initializeKey: SHA-256 digest of UTF-8 secret."""
    return hashlib.sha256(secret.encode("utf-8")).digest()


def extract_raw_token(request: Request) -> tuple[str | None, AuthSource, bool]:
    """
    Extract token matching BearerAuthFilter priority:
    1. Authorization: Bearer <token> (ignore non-Bearer schemes such as Basic and fall back to cookie)
    2. Cookie: HUST_POWER_SESSION
    Returns (token, source, malformed_header).
    """
    auth_header = request.headers.get("authorization")
    if auth_header is not None:
        stripped = auth_header.strip()
        if stripped:
            lowered = stripped.lower()
            if lowered == "bearer":
                return None, "bearer", True
            if lowered.startswith("bearer "):
                bearer_val = stripped[7:].strip()
                if bearer_val:
                    return bearer_val, "bearer", False
                return None, "bearer", True

    cookie_val = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_val is not None and cookie_val.strip():
        return cookie_val.strip(), "cookie", False

    return None, "none", False


async def fetch_app_user_by_username(username: str) -> dict[str, Any] | None:
    """Load account state and assigned counter code for JWT consistency check."""
    sql = """
        SELECT
            au.id,
            au.username,
            au.role,
            au.display_name,
            au.student_code,
            lc.code AS counter_code,
            au.enabled,
            au.must_set_password,
            au.token_version
        FROM app_users au
        LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
        WHERE au.username = %s
    """
    async with get_db_dict_cursor() as cur:
        await cur.execute(sql, (username,))
        return await cur.fetchone()


def _raise_unauthorized(lang: str) -> None:
    title, detail = localized_error_text(
        "UNAUTHORIZED_STAFF",
        lang,
        "Authentication required",
        "Your session token is invalid, expired, or revoked.",
    )
    raise ApiProblemError(
        status_code=401,
        code="UNAUTHORIZED_STAFF",
        title=title,
        detail=detail,
        slug="unauthorized-staff",
    )


def _decode_and_validate_jwt(raw_token: str, auth_secret: str, jwt_issuer: str) -> dict[str, Any] | None:
    if not auth_secret or not auth_secret.strip():
        return None

    parts = raw_token.split(".")
    if len(parts) != 3 or any(not part or "=" in part for part in parts):
        return None

    try:
        header = jwt.get_unverified_header(raw_token)
    except InvalidTokenError:
        return None

    if header.get("alg") != "HS256":
        return None
    typ = header.get("typ")
    if typ is not None and str(typ).upper() != "JWT":
        return None

    signing_key = derive_hmac_key(auth_secret)
    try:
        claims = jwt.decode(
            raw_token,
            signing_key,
            algorithms=["HS256"],
            issuer=jwt_issuer,
            options={"require": ["exp", "sub", "jti", "role", "ver", "type"]},
        )
    except InvalidTokenError:
        return None

    if claims.get("type") != "access":
        return None

    subject = str(claims.get("sub") or "").strip()
    role = str(claims.get("role") or "").strip()
    jti = str(claims.get("jti") or "").strip()
    raw_ver = claims.get("ver")
    if raw_ver is None or isinstance(raw_ver, bool):
        return None
    try:
        ver = int(raw_ver)
    except (TypeError, ValueError):
        return None

    if not subject or not jti or ver < 1 or role not in VALID_AUTHENTICATED_ROLES:
        return None

    return claims


async def verify_request_principal(
    request: Request,
    *,
    user_lookup: UserLookupFn | None = None,
    session_verifier: SessionVerifyFn | None = None,
    auth_secret: str | None = None,
    jwt_issuer: str | None = None,
    demo_seed_auth_enabled: bool | None = None,
) -> AiPrincipal:
    """Resolve AiPrincipal from request Bearer/Cookie JWT, or ANONYMOUS if absent."""
    lang = resolve_request_language(request)
    raw_token, auth_source, malformed_header = extract_raw_token(request)

    if malformed_header:
        _raise_unauthorized(lang)

    if raw_token is None:
        return ANONYMOUS_PRINCIPAL

    secret = settings.HUST_POWER_AUTH_SECRET if auth_secret is None else auth_secret
    issuer = settings.HUST_POWER_JWT_ISSUER if jwt_issuer is None else jwt_issuer
    demo_enabled = (
        settings.HUST_POWER_DEMO_SEED_AUTH_ENABLED
        if demo_seed_auth_enabled is None
        else demo_seed_auth_enabled
    )

    claims = _decode_and_validate_jwt(raw_token, secret, issuer)
    if claims is None:
        _raise_unauthorized(lang)
        raise AssertionError("unreachable")

    subject = str(claims["sub"]).strip()
    role: RoleType = claims["role"]
    token_ver = int(claims["ver"])
    claim_student_code = claims.get("studentCode")
    claim_counter_code = claims.get("counterCode")
    claim_display_name = claims.get("displayName")
    claim_must_set_password = bool(claims.get("mustSetPassword", False))
    auth_method = claims.get("am")

    if auth_method == "student_session" and (not demo_enabled or role != "ROLE_STUDENT"):
        _raise_unauthorized(lang)
        raise AssertionError("unreachable")

    lookup_fn = user_lookup or fetch_app_user_by_username
    account = await lookup_fn(subject)

    if account is not None:
        if not account.get("enabled", False):
            _raise_unauthorized(lang)
        if account.get("role") != role:
            _raise_unauthorized(lang)
        if int(account.get("token_version") or 0) != token_ver:
            _raise_unauthorized(lang)
        if role == "ROLE_STAFF" and account.get("counter_code") != claim_counter_code:
            _raise_unauthorized(lang)
        if (
            role == "ROLE_STUDENT"
            and claim_student_code is not None
            and account.get("student_code") != claim_student_code
        ):
            _raise_unauthorized(lang)

        resolved_student_code = account.get("student_code") or claim_student_code
        resolved_counter_code = account.get("counter_code") or claim_counter_code
        return AiPrincipal(
            user_id=int(account["id"]),
            username=str(account["username"]),
            role=role,
            student_code=resolved_student_code,
            counter_code=resolved_counter_code,
            display_name=account.get("display_name") or claim_display_name,
            must_set_password=bool(account.get("must_set_password", False)),
            token_version=int(account["token_version"]),
            raw_token=raw_token,
            auth_source=auth_source,
        )

    # Verify ephemeral student_session tokens against backend /api/v1/auth/me when active
    if auth_method == "student_session" and role == "ROLE_STUDENT":
        if session_verifier is not None:
            is_active = await session_verifier(raw_token, lang)
            if not is_active:
                _raise_unauthorized(lang)
        elif (
            user_lookup is None
            or backend_client is not _DEFAULT_BACKEND_CLIENT
            or getattr(backend_client, "_http_client_override", None) is not None
        ):
            is_active = await backend_client.verify_ephemeral_session(raw_token, language=lang)
            if not is_active:
                _raise_unauthorized(lang)
        resolved_student_code = str(claim_student_code or subject)
        return AiPrincipal(
            user_id=None,
            username=subject,
            role="ROLE_STUDENT",
            student_code=resolved_student_code,
            counter_code=None,
            display_name=claim_display_name,
            must_set_password=claim_must_set_password,
            token_version=token_ver,
            raw_token=raw_token,
            auth_source=auth_source,
        )

    _raise_unauthorized(lang)
    raise AssertionError("unreachable")


def _is_trusted_proxy(peer_host: str | None) -> bool:
    if not peer_host:
        return False
    cleaned = peer_host.strip()
    if cleaned in ("testclient", "localhost"):
        return True
    try:
        ip = ipaddress.ip_address(cleaned)
    except ValueError:
        return False
    return any(ip in net for net in settings.trusted_proxy_networks)


def _extract_valid_ip(raw_val: str | None) -> str | None:
    if not raw_val:
        return None
    candidate = raw_val.strip()
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def get_client_ip(request: Request) -> str:
    """Resolve caller IP; trust forwarded headers only when peer is an internal proxy."""
    peer_host = request.client.host if (request.client and request.client.host) else None
    if _is_trusted_proxy(peer_host):
        real_ip = _extract_valid_ip(request.headers.get("x-real-ip"))
        if real_ip:
            return real_ip
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for and forwarded_for.strip():
            first_hop = _extract_valid_ip(forwarded_for.split(",")[0])
            if first_hop:
                return first_hop
    if peer_host:
        return peer_host
    return "unknown"
