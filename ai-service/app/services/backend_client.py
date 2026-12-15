"""Zero-Trust HTTP client forwarding caller JWT/Accept-Language to Spring Boot backend."""

import logging
import re
from typing import Any
from urllib.parse import quote

import httpx

from app.config import settings
from app.core.http_client import http_client_manager

logger = logging.getLogger("app.services.backend_client")

_SAFE_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.,_-]{0,31}$")
MAX_LOAN_QR_LENGTH = 160
STUDENT_CODE_RE = re.compile(r"^(?:20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$")
CANONICAL_HOLD_QR_RE = re.compile(
    r"^powerlink://hold/(PL-\d{3,})/([A-Za-z0-9_-]{4,32})/?$",
    re.IGNORECASE,
)


def is_valid_student_code(value: str) -> bool:
    """Validate against the exact HUST student code regex enforced by Spring Boot."""
    return bool(value and STUDENT_CODE_RE.fullmatch(value))


def parse_canonical_hold_qr(value: str) -> tuple[str, str, str] | None:
    """Parse canonical student-bound hold QR ``powerlink://hold/PL-xxxx/studentCode``."""
    cleaned = value.strip()
    if not cleaned or len(cleaned) > MAX_LOAN_QR_LENGTH:
        return None
    match = CANONICAL_HOLD_QR_RE.fullmatch(cleaned)
    if not match:
        return None
    pickup_code = match.group(1).upper()
    student_code = match.group(2)
    if not is_valid_student_code(student_code):
        return None
    return f"powerlink://hold/{pickup_code}/{student_code}", pickup_code, student_code


class BackendApiError(Exception):
    """Error surfaced from Spring Boot domain service (RFC 9457 ProblemDetail)."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        title: str,
        detail: str,
        suggested_alternatives: list[dict[str, Any]] | None = None,
        violations: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.title = title
        self.detail = detail
        self.suggested_alternatives = suggested_alternatives
        self.violations = violations


def _encode_safe_code_segment(value: str, field_name: str) -> str:
    if not isinstance(value, str):
        raise BackendApiError(
            status_code=400,
            code="VALIDATION_ERROR",
            title="Validation error",
            detail=f"{field_name} must be a string.",
        )
    cleaned = value.strip()
    if (
        not cleaned
        or ".." in cleaned
        or any(ch in cleaned for ch in ("?", "#", "/", "\\"))
        or not _SAFE_CODE_RE.fullmatch(cleaned)
    ):
        raise BackendApiError(
            status_code=400,
            code="VALIDATION_ERROR",
            title="Validation error",
            detail=f"{field_name} contains invalid characters or format.",
        )
    return quote(cleaned, safe="")


def _encode_positive_int_segment(value: int, field_name: str) -> str:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise BackendApiError(
            status_code=400,
            code="VALIDATION_ERROR",
            title="Validation error",
            detail=f"{field_name} must be a positive integer.",
        )
    return quote(str(value), safe="")


class BackendClient:
    """Typed REST adapter over Spring Boot /api/v1/* endpoints."""

    def __init__(self, http_client: httpx.AsyncClient | None = None) -> None:
        self._http_client_override = http_client

    @property
    def _client(self) -> httpx.AsyncClient:
        if self._http_client_override is not None:
            return self._http_client_override
        return http_client_manager.get_client()

    @staticmethod
    def _build_headers(raw_token: str | None, language: str) -> dict[str, str]:
        headers = {
            "Accept": "application/json, application/problem+json",
            "Accept-Language": language if language in ("vi", "en", "ja") else "vi",
        }
        if raw_token:
            headers["Authorization"] = f"Bearer {raw_token}"
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        raw_token: str | None = None,
        language: str = "vi",
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        timeout: float = 10.0,
    ) -> Any:
        url = f"{settings.BACKEND_BASE_URL.rstrip('/')}{path}"
        headers = self._build_headers(raw_token, language)
        if json_body is not None:
            headers["Content-Type"] = "application/json"

        clean_params = {k: v for k, v in (params or {}).items() if v is not None}

        try:
            resp = await self._client.request(
                method,
                url,
                headers=headers,
                params=clean_params or None,
                json=json_body,
                timeout=timeout,
            )
        except httpx.HTTPError as exc:
            logger.warning("[BackendClient] HTTP error calling %s %s: %s", method, path, exc)
            raise BackendApiError(
                status_code=503,
                code="BACKEND_UNAVAILABLE",
                title="Backend service unavailable",
                detail="Cannot reach core PowerLink service right now.",
            ) from exc

        if resp.status_code == 204:
            return None

        if 200 <= resp.status_code < 300:
            if not resp.content:
                return None
            try:
                return resp.json()
            except ValueError as exc:
                logger.warning(
                    "[BackendClient] Invalid JSON on %s %s (HTTP %d)",
                    method,
                    path,
                    resp.status_code,
                )
                raise BackendApiError(
                    status_code=502,
                    code="BACKEND_INVALID_RESPONSE",
                    title="Invalid backend response",
                    detail="Core PowerLink service returned a malformed JSON response.",
                ) from exc

        payload: dict[str, Any] = {}
        try:
            parsed = resp.json()
            if isinstance(parsed, dict):
                payload = parsed
        except ValueError:
            logger.warning(
                "[BackendClient] Non-JSON error response on %s %s (HTTP %d)",
                method,
                path,
                resp.status_code,
            )

        raise BackendApiError(
            status_code=resp.status_code,
            code=str(payload.get("code") or f"BACKEND_HTTP_{resp.status_code}"),
            title=str(payload.get("title") or "Backend request rejected"),
            detail=str(payload.get("detail") or f"Request rejected by backend (HTTP {resp.status_code})."),
            suggested_alternatives=payload.get("suggestedAlternatives"),
            violations=payload.get("violations"),
        )

    async def _request_dict(
        self,
        method: str,
        path: str,
        *,
        raw_token: str | None = None,
        language: str = "vi",
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        timeout: float = 10.0,
    ) -> dict[str, Any]:
        data = await self._request(
            method,
            path,
            raw_token=raw_token,
            language=language,
            params=params,
            json_body=json_body,
            timeout=timeout,
        )
        if data is None:
            return {}
        if not isinstance(data, dict):
            raise BackendApiError(
                status_code=502,
                code="BACKEND_INVALID_RESPONSE",
                title="Invalid backend response",
                detail="Core PowerLink service returned an unexpected JSON object shape.",
            )
        return data

    async def _request_optional_dict(
        self,
        method: str,
        path: str,
        *,
        raw_token: str | None = None,
        language: str = "vi",
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        timeout: float = 10.0,
    ) -> dict[str, Any] | None:
        data = await self._request(
            method,
            path,
            raw_token=raw_token,
            language=language,
            params=params,
            json_body=json_body,
            timeout=timeout,
        )
        if data is None:
            return None
        if not isinstance(data, dict):
            raise BackendApiError(
                status_code=502,
                code="BACKEND_INVALID_RESPONSE",
                title="Invalid backend response",
                detail="Core PowerLink service returned an unexpected JSON object shape.",
            )
        return data

    async def _request_list(
        self,
        method: str,
        path: str,
        *,
        raw_token: str | None = None,
        language: str = "vi",
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        timeout: float = 10.0,
    ) -> list[dict[str, Any]]:
        data = await self._request(
            method,
            path,
            raw_token=raw_token,
            language=language,
            params=params,
            json_body=json_body,
            timeout=timeout,
        )
        if data is None:
            return []
        if not isinstance(data, list):
            raise BackendApiError(
                status_code=502,
                code="BACKEND_INVALID_RESPONSE",
                title="Invalid backend response",
                detail="Core PowerLink service returned an unexpected JSON array shape.",
            )
        return [item for item in data if isinstance(item, dict)]

    async def check_health(self) -> bool:
        try:
            url = f"{settings.BACKEND_BASE_URL.rstrip('/')}/actuator/health"
            resp = await self._client.get(url, timeout=1.5)
            return resp.status_code == 200
        except Exception:
            return False

    # ── Public Read APIs ──────────────────────────────────────────────────────

    async def get_current_shift(self, language: str = "vi") -> dict[str, Any]:
        return await self._request_dict("GET", "/api/v1/shifts/current", language=language)

    async def list_buildings(self, language: str = "vi") -> list[dict[str, Any]]:
        return await self._request_list("GET", "/api/v1/topology/buildings", language=language)

    async def search_rooms(
        self,
        *,
        building_code: str | None = None,
        shift_code: str | None = None,
        only_available: bool | None = None,
        min_free_ports: int | None = None,
        outlet_type: str | None = None,
        query: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        return await self._request_dict(
            "GET",
            "/api/v1/rooms",
            language=language,
            params={
                "buildingCode": building_code,
                "shiftCode": shift_code,
                "onlyAvailable": only_available,
                "minFreePorts": min_free_ports,
                "outletType": outlet_type,
                "query": query,
            },
        )

    async def get_floor_map(
        self,
        building_code: str,
        floor_number: int,
        *,
        shift_code: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        _encode_safe_code_segment(building_code, "buildingCode")
        if (
            isinstance(floor_number, bool)
            or not isinstance(floor_number, int)
            or not (1 <= floor_number <= 30)
        ):
            raise BackendApiError(
                status_code=400,
                code="VALIDATION_ERROR",
                title="Validation error",
                detail="floorNumber must be an integer between 1 and 30.",
            )
        return await self._request_dict(
            "GET",
            "/api/v1/rooms/floor-map",
            language=language,
            params={
                "buildingCode": building_code.strip().upper(),
                "floorNumber": floor_number,
                "shiftCode": shift_code,
            },
        )

    async def get_room_map(
        self,
        room_code: str,
        *,
        shift_code: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_room = _encode_safe_code_segment(room_code, "roomCode")
        return await self._request_dict(
            "GET",
            f"/api/v1/rooms/{safe_room}/map",
            language=language,
            params={"shiftCode": shift_code},
        )

    async def list_counters(
        self,
        *,
        building_code: str | None = None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        return await self._request_list(
            "GET",
            "/api/v1/counters",
            language=language,
            params={"buildingCode": building_code},
        )

    async def get_lending_policy(self, language: str = "vi") -> dict[str, Any]:
        return await self._request_dict("GET", "/api/v1/lending/policy", language=language)

    # ── Student APIs ──────────────────────────────────────────────────────────

    async def get_my_active_desk(self, raw_token: str, language: str = "vi") -> dict[str, Any] | None:
        return await self._request_optional_dict(
            "GET",
            "/api/v1/student/active-desk",
            raw_token=raw_token,
            language=language,
        )

    async def get_my_lending_status(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
        return await self._request_dict(
            "GET",
            "/api/v1/student/lending-status",
            raw_token=raw_token,
            language=language,
        )

    async def create_hold(
        self,
        raw_token: str,
        *,
        counter_id: int,
        need_extension_cord: bool = False,
        laptop_battery_percent: int | None = None,
        requested_loan_minutes: int | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "counterId": counter_id,
            "needExtensionCord": need_extension_cord,
        }
        if laptop_battery_percent is not None:
            body["laptopBatteryPercent"] = laptop_battery_percent
        if requested_loan_minutes is not None:
            body["requestedLoanMinutes"] = requested_loan_minutes
        return await self._request_dict(
            "POST",
            "/api/v1/holds",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    async def cancel_hold(self, raw_token: str, *, hold_id: int, language: str = "vi") -> dict[str, Any]:
        safe_hold_id = _encode_positive_int_segment(hold_id, "holdId")
        return await self._request_dict(
            "DELETE",
            f"/api/v1/holds/{safe_hold_id}",
            raw_token=raw_token,
            language=language,
        )

    async def check_in_desk(
        self,
        raw_token: str,
        *,
        desk_id: int,
        shift_code: str | None = None,
        port_count: int = 1,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_desk_id = _encode_positive_int_segment(desk_id, "deskId")
        body: dict[str, Any] = {"portCount": port_count}
        if shift_code:
            body["shiftCode"] = shift_code
        return await self._request_dict(
            "POST",
            f"/api/v1/desks/{safe_desk_id}/check-in",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    async def leave_desk(
        self,
        raw_token: str,
        *,
        desk_id: int,
        session_id: int | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_desk_id = _encode_positive_int_segment(desk_id, "deskId")
        body: dict[str, Any] = {}
        if session_id is not None:
            body["sessionId"] = session_id
        return await self._request_dict(
            "POST",
            f"/api/v1/desks/{safe_desk_id}/leave",
            raw_token=raw_token,
            language=language,
            json_body=body or None,
        )

    async def report_desk_issue(
        self,
        raw_token: str,
        *,
        desk_id: int,
        reported_status: str,
        note: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_desk_id = _encode_positive_int_segment(desk_id, "deskId")
        body: dict[str, Any] = {"reportedStatus": reported_status}
        if note:
            body["note"] = note[:500]
        return await self._request_dict(
            "POST",
            f"/api/v1/desks/{safe_desk_id}/report",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    async def extend_loan(
        self,
        raw_token: str,
        *,
        loan_id: int,
        extend_minutes: int,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_loan_id = _encode_positive_int_segment(loan_id, "loanId")
        return await self._request_dict(
            "POST",
            f"/api/v1/loans/{safe_loan_id}/extend",
            raw_token=raw_token,
            language=language,
            json_body={"extendMinutes": extend_minutes},
        )

    # ── Staff APIs ────────────────────────────────────────────────────────────

    async def list_staff_loans(
        self,
        raw_token: str,
        *,
        counter_id: int | None = None,
        status: list[str] | None = None,
        student_code: str | None = None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {
            "counterId": counter_id,
            "studentCode": student_code,
        }
        if status:
            params["status"] = status
        return await self._request_list(
            "GET",
            "/api/v1/staff/loans",
            raw_token=raw_token,
            language=language,
            params=params,
        )

    async def lookup_staff_loans_narrow(
        self,
        raw_token: str,
        *,
        student_code: str | None = None,
        loan_qr: str | None = None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        """Narrow cross-counter lookup of active/overdue loans by exact studentCode or canonical loanQr."""
        cleaned_student = (
            student_code.strip() if isinstance(student_code, str) and student_code.strip() else None
        )
        cleaned_qr = loan_qr.strip() if isinstance(loan_qr, str) and loan_qr.strip() else None
        if (cleaned_student is None) == (cleaned_qr is None):
            raise BackendApiError(
                status_code=400,
                code="VALIDATION_ERROR",
                title="Validation error",
                detail="Provide exactly one of studentCode or loanQr.",
            )
        if cleaned_student is not None and not is_valid_student_code(cleaned_student):
            raise BackendApiError(
                status_code=400,
                code="VALIDATION_ERROR",
                title="Validation error",
                detail="Invalid studentCode: provide an exact HUST student code.",
            )
        canonical_qr: str | None = None
        if cleaned_qr is not None:
            parsed_qr = parse_canonical_hold_qr(cleaned_qr)
            if parsed_qr is None:
                raise BackendApiError(
                    status_code=400,
                    code="VALIDATION_ERROR",
                    title="Validation error",
                    detail=(
                        "Invalid loanQr: provide ONLY a full student-bound hold QR URI "
                        "(e.g. powerlink://hold/PL-0004/20235768) or use exact studentCode. "
                        "Bare PL-xxxx pickup codes and legacy powerlink:hold:* payloads are rejected."
                    ),
                )
            canonical_qr = parsed_qr[0]
        return await self._request_list(
            "GET",
            "/api/v1/staff/loans/lookup",
            raw_token=raw_token,
            language=language,
            params={
                "studentCode": cleaned_student,
                "loanQr": canonical_qr,
            },
        )

    async def list_staff_holds(
        self,
        raw_token: str,
        *,
        counter_id: int | None = None,
        student_code: str | None = None,
        status: str | None = "HELD",
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {
            "counterId": counter_id,
            "studentCode": student_code,
            "status": status,
        }
        return await self._request_list(
            "GET",
            "/api/v1/staff/holds",
            raw_token=raw_token,
            language=language,
            params=params,
        )

    async def lookup_active_holds_for_staff(
        self,
        student_code: str,
        *,
        raw_token: str = "",
        counter_id: int | None = None,
        language: str = "vi",
    ) -> list[dict[str, Any]]:
        """Query backend GET /api/v1/staff/holds forwarding caller token and counter scope."""
        return await self.list_staff_holds(
            raw_token,
            counter_id=counter_id,
            student_code=student_code.strip(),
            status="HELD",
            language=language,
        )

    async def staff_checkout(
        self,
        raw_token: str,
        *,
        student_code_or_qr: str,
        counter_id: int,
        hold_id: int | None = None,
        need_extension_cord: bool | None = None,
        requested_loan_minutes: int | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "studentCodeOrQr": student_code_or_qr,
            "counterId": counter_id,
        }
        if hold_id is not None:
            body["holdId"] = hold_id
        if need_extension_cord is not None:
            body["needExtensionCord"] = need_extension_cord
        if requested_loan_minutes is not None:
            body["requestedLoanMinutes"] = requested_loan_minutes
        return await self._request_dict(
            "POST",
            "/api/v1/staff/loans/checkout",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    async def staff_return(
        self,
        raw_token: str,
        *,
        loan_id: int,
        counter_id: int,
        condition_note: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_loan_id = _encode_positive_int_segment(loan_id, "loanId")
        body: dict[str, Any] = {"counterId": counter_id}
        if condition_note:
            body["conditionNote"] = condition_note[:500]
        return await self._request_dict(
            "POST",
            f"/api/v1/staff/loans/{safe_loan_id}/return",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    async def staff_swap(
        self,
        raw_token: str,
        *,
        loan_id: int,
        counter_id: int,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_loan_id = _encode_positive_int_segment(loan_id, "loanId")
        return await self._request_dict(
            "POST",
            f"/api/v1/staff/loans/{safe_loan_id}/swap",
            raw_token=raw_token,
            language=language,
            json_body={"counterId": counter_id},
        )

    async def staff_restock(
        self,
        raw_token: str,
        *,
        counter_id: int,
        added_batteries: int | None = None,
        added_extension_cords: int | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_counter_id = _encode_positive_int_segment(counter_id, "counterId")
        body: dict[str, Any] = {}
        if added_batteries is not None:
            body["addedBatteries"] = added_batteries
        if added_extension_cords is not None:
            body["addedExtensionCords"] = added_extension_cords
        return await self._request_dict(
            "POST",
            f"/api/v1/staff/counters/{safe_counter_id}/restock",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )

    # ── Admin APIs ────────────────────────────────────────────────────────────

    async def get_admin_overview(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
        return await self._request_dict(
            "GET",
            "/api/v1/admin/overview",
            raw_token=raw_token,
            language=language,
        )

    async def list_admin_buildings(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
        return await self._request_dict(
            "GET",
            "/api/v1/admin/buildings",
            raw_token=raw_token,
            language=language,
        )

    async def patch_admin_building(
        self,
        raw_token: str,
        *,
        building_code: str,
        power_link_enabled: bool,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_building = _encode_safe_code_segment(building_code, "buildingCode")
        return await self._request_dict(
            "PATCH",
            f"/api/v1/admin/buildings/{safe_building}",
            raw_token=raw_token,
            language=language,
            json_body={"powerLinkEnabled": power_link_enabled},
        )

    async def list_admin_reports(
        self,
        raw_token: str,
        *,
        status: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        return await self._request_dict(
            "GET",
            "/api/v1/admin/reports",
            raw_token=raw_token,
            language=language,
            params={"status": status},
        )

    async def triage_admin_report(
        self,
        raw_token: str,
        *,
        report_id: int,
        status: str,
        desk_status_action: str | None = None,
        resolution_note: str | None = None,
        language: str = "vi",
    ) -> dict[str, Any]:
        safe_report_id = _encode_positive_int_segment(report_id, "reportId")
        body: dict[str, Any] = {"status": status}
        if desk_status_action:
            body["deskStatusAction"] = desk_status_action
        if resolution_note:
            body["resolutionNote"] = resolution_note[:500]
        return await self._request_dict(
            "PATCH",
            f"/api/v1/admin/reports/{safe_report_id}",
            raw_token=raw_token,
            language=language,
            json_body=body,
        )


backend_client = BackendClient()
