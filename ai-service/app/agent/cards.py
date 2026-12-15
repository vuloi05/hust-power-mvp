"""Typed zero-secret rich preview card schemas and role-gated builders."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.security import AiPrincipal

_FORBIDDEN_SECRET_KEYS = frozenset(
    {
        "qrPayload",
        "qr_payload",
        "hmac",
        "token",
        "secret",
        "rawToken",
        "raw_token",
        "accessToken",
        "refreshToken",
    }
)

_DEFAULT_COUNTER_NAMES: dict[str, dict[str, str]] = {
    "D9-T1": {
        "vi": "Quầy tầng 1 tòa D9",
        "en": "D9 Floor 1 Counter",
        "ja": "D9棟1階カウンター",
    },
    "D4-T1": {
        "vi": "Quầy tầng 1 tòa D4",
        "en": "D4 Floor 1 Counter",
        "ja": "D4棟1階カウンター",
    },
    "TC-T1": {
        "vi": "Quầy tầng 1 tòa TC",
        "en": "TC Floor 1 Counter",
        "ja": "TC棟1階カウンター",
    },
    "TQB-T3": {
        "vi": "Quầy tầng 3 Thư viện Tạ Quang Bửu",
        "en": "TQB Library Floor 3 Counter",
        "ja": "TQB図書館3階カウンター",
    },
    "TQB-T4": {
        "vi": "Quầy tầng 4 Thư viện Tạ Quang Bửu",
        "en": "TQB Library Floor 4 Counter",
        "ja": "TQB図書館4階カウンター",
    },
}

_ACTIVE_HOLD_STATUSES = frozenset({"HELD", "ACTIVE"})
_ACTIVE_LOAN_STATUSES = frozenset({"ACTIVE", "OVERDUE"})
_SAFE_LINK_PREFIXES = ("/map", "/lending", "/staff", "/admin")


def is_safe_ai_link(to: str) -> bool:
    """Enforce same-origin relative path safety (reject //evil.com, traversal, backslashes)."""
    if not isinstance(to, str):
        return False
    cleaned = to.strip()
    if (
        not cleaned.startswith("/")
        or cleaned.startswith("//")
        or "\\" in cleaned
        or ".." in cleaned
        or any(ord(ch) <= 31 or ord(ch) == 127 for ch in cleaned)
    ):
        return False
    lowered = cleaned.lower()
    if "%5c" in lowered or "%2e" in lowered or "%00" in lowered:
        return False
    path_only = cleaned.split("?", 1)[0].split("#", 1)[0]
    return any(path_only == p or path_only.startswith(f"{p}/") for p in _SAFE_LINK_PREFIXES)


class HoldQrCard(BaseModel):
    """Student-only 5-minute hold preview card (strictly zero QR secret)."""

    model_config = ConfigDict(extra="ignore")

    type: Literal["HOLD_QR"] = "HOLD_QR"
    holdId: int = Field(gt=0)
    pickupCode: str
    counterCode: str
    counterName: str
    status: str
    needExtensionCord: bool = False
    requestedLoanMinutes: int = 120
    heldAt: str | None = None
    expiresAt: str | None = None


class LoanTimerCard(BaseModel):
    """Student-only active/extended 100W battery loan timer card."""

    model_config = ConfigDict(extra="ignore")

    type: Literal["LOAN_TIMER"] = "LOAN_TIMER"
    loanId: int = Field(gt=0)
    counterCode: str
    counterName: str
    batterySerial: str | None = None
    batteryChargePercent: int | None = None
    hasExtensionCord: bool = False
    status: str
    checkedOutAt: str | None = None
    dueAt: str | None = None
    extensionCount: int = 0
    maxExtensions: int = 2


AiRichCard = HoldQrCard | LoanTimerCard


def resolve_counter_name(
    counter_code: str,
    *,
    counters: list[dict[str, Any]] | None = None,
    language: str = "vi",
) -> str:
    """Resolve localized counter display name with deterministic fallback."""
    normalized = counter_code.strip().upper()
    lang = language if language in ("vi", "en", "ja") else "vi"
    if counters and normalized:
        for item in counters:
            if not isinstance(item, dict):
                continue
            if str(item.get("code") or "").strip().upper() != normalized:
                continue
            note_keys = (
                ("locationNoteVi", "locationNoteEn", "locationNoteJa")
                if lang == "vi"
                else ("locationNoteJa", "locationNoteEn", "locationNoteVi")
                if lang == "ja"
                else ("locationNoteEn", "locationNoteVi", "locationNoteJa")
            )
            for key in (*note_keys, "name", "counterName"):
                val = item.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()
    if normalized in _DEFAULT_COUNTER_NAMES:
        return _DEFAULT_COUNTER_NAMES[normalized][lang]
    return normalized or counter_code


def _to_optional_str(value: Any) -> str | None:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned if cleaned else None
    return None


def _to_int(value: Any, default: int) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned.isascii() and cleaned.lstrip("-").isdigit():
            return int(cleaned)
    return default


def _to_optional_int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned.isascii() and cleaned.lstrip("-").isdigit():
            return int(cleaned)
    return None


def _strip_forbidden_secrets(card_dict: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in card_dict.items() if k not in _FORBIDDEN_SECRET_KEYS}


def build_hold_qr_card(
    payload: dict[str, Any],
    *,
    counters: list[dict[str, Any]] | None = None,
    language: str = "vi",
) -> dict[str, Any] | None:
    """Build a validated, zero-secret HOLD_QR card dictionary."""
    hold_id = _to_optional_int(payload.get("holdId"))
    if hold_id is None or hold_id <= 0:
        return None
    counter_code = str(payload.get("counterCode") or "").strip().upper()
    counter_name = _to_optional_str(payload.get("counterName")) or resolve_counter_name(
        counter_code, counters=counters, language=language
    )
    status = str(payload.get("status") or "HELD").strip().upper()
    card = HoldQrCard(
        holdId=hold_id,
        pickupCode=str(payload.get("pickupCode") or "").strip(),
        counterCode=counter_code,
        counterName=counter_name,
        status=status,
        needExtensionCord=bool(payload.get("needExtensionCord", False)),
        requestedLoanMinutes=max(30, _to_int(payload.get("requestedLoanMinutes"), 120)),
        heldAt=_to_optional_str(payload.get("heldAt")),
        expiresAt=_to_optional_str(payload.get("expiresAt")),
    )
    return _strip_forbidden_secrets(card.model_dump())


def build_loan_timer_card(
    payload: dict[str, Any],
    *,
    counters: list[dict[str, Any]] | None = None,
    language: str = "vi",
) -> dict[str, Any] | None:
    """Build a validated, zero-secret LOAN_TIMER card dictionary."""
    loan_id = _to_optional_int(payload.get("loanId"))
    if loan_id is None or loan_id <= 0:
        return None
    counter_code = str(payload.get("counterCode") or "").strip().upper()
    counter_name = _to_optional_str(payload.get("counterName")) or resolve_counter_name(
        counter_code, counters=counters, language=language
    )
    status = str(payload.get("status") or "ACTIVE").strip().upper()
    card = LoanTimerCard(
        loanId=loan_id,
        counterCode=counter_code,
        counterName=counter_name,
        batterySerial=_to_optional_str(payload.get("batterySerial")),
        batteryChargePercent=_to_optional_int(payload.get("batteryChargePercent")),
        hasExtensionCord=bool(payload.get("hasExtensionCord", False)),
        status=status,
        checkedOutAt=_to_optional_str(payload.get("checkedOutAt")),
        dueAt=_to_optional_str(payload.get("dueAt")),
        extensionCount=max(0, _to_int(payload.get("extensionCount"), 0)),
        maxExtensions=max(0, _to_int(payload.get("maxExtensions"), 2)),
    )
    return _strip_forbidden_secrets(card.model_dump())


def build_cards_from_tool_outputs(
    *,
    principal: AiPrincipal,
    tool_outputs: list[tuple[str, dict[str, Any]]],
    language: str = "vi",
) -> list[dict[str, Any]]:
    """Build typed HOLD_QR / LOAN_TIMER cards strictly for ROLE_STUDENT from verified tool outputs."""
    if not principal.is_authenticated or principal.role != "ROLE_STUDENT":
        return []

    counters: list[dict[str, Any]] = []
    latest_lending: dict[str, Any] | None = None
    for fn_name, payload in tool_outputs:
        if not isinstance(payload, dict) or payload.get("error"):
            continue
        if fn_name == "list_counters" and isinstance(payload.get("counters"), list):
            counters = [c for c in payload["counters"] if isinstance(c, dict)]
        elif fn_name == "get_my_lending_status":
            latest_lending = payload

    if not latest_lending:
        return []

    cards: list[dict[str, Any]] = []
    active_hold = latest_lending.get("activeHold")
    if isinstance(active_hold, dict) and active_hold.get("holdId"):
        hold_status = str(active_hold.get("status") or "HELD").strip().upper()
        if hold_status in _ACTIVE_HOLD_STATUSES:
            card = build_hold_qr_card(active_hold, counters=counters, language=language)
            if card is not None:
                cards.append(card)

    active_loan = latest_lending.get("activeLoan")
    if isinstance(active_loan, dict) and active_loan.get("loanId"):
        loan_status = str(active_loan.get("status") or "ACTIVE").strip().upper()
        if loan_status in _ACTIVE_LOAN_STATUSES:
            card = build_loan_timer_card(active_loan, counters=counters, language=language)
            if card is not None:
                cards.append(card)

    return cards


def build_cards_for_confirmed_action(
    *,
    principal: AiPrincipal,
    tool_name: str,
    result: dict[str, Any] | None,
    counters: list[dict[str, Any]] | None = None,
    language: str = "vi",
) -> list[dict[str, Any]]:
    """Build typed cards after /actions/confirm strictly for ROLE_STUDENT."""
    if not principal.is_authenticated or principal.role != "ROLE_STUDENT":
        return []
    if not isinstance(result, dict):
        return []

    if tool_name == "create_hold_5m" and result.get("holdId"):
        status = str(result.get("status") or "HELD").strip().upper()
        if status in _ACTIVE_HOLD_STATUSES:
            card = build_hold_qr_card(result, counters=counters, language=language)
            return [card] if card is not None else []

    if tool_name == "extend_loan" and result.get("loanId"):
        status = str(result.get("status") or "ACTIVE").strip().upper()
        if status in _ACTIVE_LOAN_STATUSES:
            card = build_loan_timer_card(result, counters=counters, language=language)
            return [card] if card is not None else []

    return []


def sanitize_cards_for_principal(
    raw_cards: Any,
    *,
    principal: AiPrincipal,
    language: str = "vi",
) -> list[dict[str, Any]]:
    """Role-gate and strip any forbidden secret fields when returning persisted cards."""
    if not principal.is_authenticated or principal.role != "ROLE_STUDENT":
        return []
    if not isinstance(raw_cards, list):
        return []

    out: list[dict[str, Any]] = []
    for item in raw_cards:
        if not isinstance(item, dict):
            continue
        card_type = str(item.get("type") or "").strip().upper()
        if card_type == "HOLD_QR":
            sanitized = build_hold_qr_card(item, language=language)
            if sanitized is not None:
                out.append(sanitized)
        elif card_type == "LOAN_TIMER":
            sanitized = build_loan_timer_card(item, language=language)
            if sanitized is not None:
                out.append(sanitized)
    return out
