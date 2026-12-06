"""RFC 9457 ProblemDetail responses and exception handlers (vi/en/ja)."""

import logging
from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.core.errors")

PROBLEM_MEDIA_TYPE = "application/problem+json"
PROBLEM_TYPE_PREFIX = "https://hustpower.id.vn/problems/"

_MESSAGES: dict[str, dict[str, tuple[str, str]]] = {
    "UNAUTHORIZED_STAFF": {
        "vi": ("Yêu cầu xác thực", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại."),
        "en": ("Authentication required", "Your session token is invalid, expired, or revoked."),
        "ja": ("認証が必要です", "セッションが無効または期限切れです。再度ログインしてください。"),
    },
    "FORBIDDEN_STUDENT_SCOPE": {
        "vi": ("Không đủ quyền truy cập", "Bạn không có quyền thực hiện thao tác này."),
        "en": ("Forbidden", "You do not have permission to perform this operation."),
        "ja": ("アクセス拒否", "この操作を実行する権限がありません。"),
    },
    "FORBIDDEN_WALK_IN_DISABLED": {
        "vi": (
            "Không cho phép mượn trực tiếp",
            "Quầy hiện tắt cho mượn trực tiếp đối với sinh viên chưa đăng ký tài khoản "
            "(vui lòng đăng ký hoặc giữ pin 5 phút trước).",
        ),
        "en": (
            "Walk-in checkout disabled",
            "Walk-in checkout for unregistered students is disabled at this counter "
            "(please register or place a 5-minute hold first).",
        ),
        "ja": (
            "飛び込み貸出は無効です",
            "未登録学生の飛び込み貸出は無効です"
            "（事前にアカウント登録または5分間仮予約を行ってください）。",
        ),
    },
    "CONFLICT_WRONG_COUNTER": {
        "vi": (
            "Sai quầy nhận pin",
            "Phiếu giữ chỗ này thuộc về quầy khác; không thể giao pin từ quầy hiện tại.",
        ),
        "en": (
            "Wrong lending counter",
            "This reservation belongs to a different counter and cannot be checked out here.",
        ),
        "ja": (
            "カウンター不一致",
            "この予約は別のカウンター宛てのため、現在のカウンターでは貸出できません。",
        ),
    },
    "FORBIDDEN_COUNTER_SCOPE": {
        "vi": (
            "Sai phạm vi quầy trực",
            "Tài khoản nhân viên chỉ được phép thao tác trên quầy trực được phân công.",
        ),
        "en": (
            "Counter scope forbidden",
            "Staff accounts may only operate on their assigned lending counter.",
        ),
        "ja": (
            "カウンター権限エラー",
            "スタッフアカウントは割り当てられたカウンターのみ操作できます。",
        ),
    },
    "SERVICE_UNAVAILABLE": {
        "vi": (
            "Dịch vụ tạm thời không khả dụng",
            "Xác thực JWT của dịch vụ AI chưa sẵn sàng vì HUST_POWER_AUTH_SECRET chưa được cấu hình.",
        ),
        "en": (
            "Service unavailable",
            "AI service JWT verification is unavailable because HUST_POWER_AUTH_SECRET is not configured.",
        ),
        "ja": (
            "サービス利用不可",
            "HUST_POWER_AUTH_SECRET が未設定のため、AIサービスのJWT検証を利用できません。",
        ),
    },
    "FORBIDDEN_GUEST_CHAT": {
        "vi": (
            "Không cho phép khách truy cập AI",
            "Quản trị viên đã tạm tắt trợ lý AI cho khách vãng lai. Vui lòng đăng nhập.",
        ),
        "en": ("Guest AI access disabled", "AI chat for unauthenticated guests is disabled. Please sign in."),
        "ja": ("ゲスト利用不可", "未ログインのゲスト向けAIチャットは無効です。ログインしてください。"),
    },
    "RATE_LIMIT_EXCEEDED": {
        "vi": (
            "Vượt giới hạn tần suất",
            "Bạn đã gửi quá nhiều yêu cầu AI. Vui lòng chờ một lát rồi thử lại.",
        ),
        "en": ("Rate limit exceeded", "Too many AI requests. Please wait before retrying."),
        "ja": ("レート制限超過", "リクエストが多すぎます。しばらく待ってから再試行してください。"),
    },
    "RESOURCE_NOT_FOUND": {
        "vi": ("Không tìm thấy dữ liệu", "Tài nguyên hoặc thao tác yêu cầu không tồn tại."),
        "en": ("Resource not found", "The requested resource or pending action was not found."),
        "ja": ("リソースが見つかりません", "指定されたリソースまたは操作が見つかりません。"),
    },
    "HOLD_EXPIRED": {
        "vi": ("Yêu cầu đã hết hạn", "Thao tác chờ xác nhận đã hết hạn. Hãy yêu cầu trợ lý tạo lại."),
        "en": ("Action expired", "This confirmation request has expired. Please ask the assistant again."),
        "ja": ("有効期限切れ", "この確認リクエストは期限切れです。もう一度やり直してください。"),
    },
    "INVALID_STATE_TRANSITION": {
        "vi": ("Trạng thái không hợp lệ", "Thao tác này đã được xử lý hoặc không còn ở trạng thái chờ."),
        "en": ("Invalid state transition", "This action has already been processed or is no longer pending."),
        "ja": ("状態遷移エラー", "この操作はすでに処理済みか、待機状態ではありません。"),
    },
    "VALIDATION_ERROR": {
        "vi": ("Dữ liệu không hợp lệ", "Yêu cầu gửi lên chứa tham số không hợp lệ."),
        "en": ("Validation error", "The request contains invalid parameters."),
        "ja": ("入力エラー", "リクエストパラメータが不正です。"),
    },
    "INTERNAL_ERROR": {
        "vi": ("Lỗi hệ thống nội bộ", "Hệ thống AI đang gặp sự cố tạm thời. Vui lòng thử lại sau."),
        "en": ("Internal error", "An unexpected internal error occurred. Please try again later."),
        "ja": ("内部エラー", "システム内部エラーが発生しました。後ほど再試行してください。"),
    },
}


def resolve_request_language(request: Request | None, explicit: str | None = None) -> str:
    if explicit and explicit in ("vi", "en", "ja"):
        return explicit
    if request is not None:
        header_lang = request.headers.get("accept-language", "").lower()
        if header_lang.startswith("ja"):
            return "ja"
        if header_lang.startswith("en"):
            return "en"
    return "vi"


def localized_error_text(code: str, lang: str, fallback_title: str, fallback_detail: str) -> tuple[str, str]:
    entry = _MESSAGES.get(code)
    if not entry:
        return fallback_title, fallback_detail
    return entry.get(lang, entry.get("en", (fallback_title, fallback_detail)))


class ApiProblemError(Exception):
    """Domain/HTTP error rendered as RFC 9457 ProblemDetail."""

    def __init__(
        self,
        status_code: int,
        code: str,
        title: str,
        detail: str,
        slug: str | None = None,
        headers: dict[str, str] | None = None,
        violations: list[dict[str, str]] | None = None,
        suggested_alternatives: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.title = title
        self.detail = detail
        self.slug = slug or code.lower().replace("_", "-")
        self.headers = headers or {}
        self.violations = violations
        self.suggested_alternatives = suggested_alternatives


def build_problem_detail(
    *,
    status_code: int,
    code: str,
    title: str,
    detail: str,
    instance: str,
    slug: str | None = None,
    violations: list[dict[str, str]] | None = None,
    suggested_alternatives: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    resolved_slug = slug or code.lower().replace("_", "-")
    payload: dict[str, Any] = {
        "type": f"{PROBLEM_TYPE_PREFIX}{resolved_slug}",
        "title": title,
        "status": status_code,
        "detail": detail,
        "instance": instance,
        "code": code,
        "timestamp": datetime.now(UTC).isoformat(),
    }
    if violations:
        payload["violations"] = violations
    if suggested_alternatives:
        payload["suggestedAlternatives"] = suggested_alternatives
    return payload


def register_exception_handlers(app: FastAPI) -> None:
    """Attach RFC 9457 ProblemDetail handlers to the FastAPI application."""

    @app.exception_handler(ApiProblemError)
    async def handle_api_problem(request: Request, exc: ApiProblemError) -> JSONResponse:
        body = build_problem_detail(
            status_code=exc.status_code,
            code=exc.code,
            title=exc.title,
            detail=exc.detail,
            instance=request.url.path,
            slug=exc.slug,
            violations=exc.violations,
            suggested_alternatives=exc.suggested_alternatives,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=body,
            media_type=PROBLEM_MEDIA_TYPE,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        lang = resolve_request_language(request)
        title, detail = localized_error_text(
            "VALIDATION_ERROR",
            lang,
            "Validation error",
            "The request contains invalid parameters.",
        )
        violations = [
            {
                "field": ".".join(str(part) for part in err.get("loc", []) if part != "body") or "request",
                "message": str(err.get("msg", "Invalid value")),
            }
            for err in exc.errors()
        ]
        body = build_problem_detail(
            status_code=400,
            code="VALIDATION_ERROR",
            title=title,
            detail=detail,
            instance=request.url.path,
            slug="validation-error",
            violations=violations,
        )
        return JSONResponse(status_code=400, content=body, media_type=PROBLEM_MEDIA_TYPE)

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        lang = resolve_request_language(request)
        if exc.status_code == 401:
            code = "UNAUTHORIZED_STAFF"
            slug = "unauthorized-staff"
            title, detail = localized_error_text(code, lang, "Authentication required", str(exc.detail))
        elif exc.status_code == 403:
            code = "FORBIDDEN_STUDENT_SCOPE"
            slug = "forbidden-student-scope"
            title, detail = localized_error_text(code, lang, "Forbidden", str(exc.detail))
        elif exc.status_code == 404:
            code = "RESOURCE_NOT_FOUND"
            slug = "resource-not-found"
            title, detail = localized_error_text(
                code, lang, "Resource not found", "The requested endpoint or resource was not found."
            )
        elif exc.status_code == 405:
            code = "METHOD_NOT_ALLOWED"
            slug = "method-not-allowed"
            title = "Method not allowed"
            detail = str(exc.detail)
        else:
            code = "HTTP_ERROR"
            slug = "http-error"
            title = "Request error"
            detail = str(exc.detail)
        body = build_problem_detail(
            status_code=exc.status_code,
            code=code,
            title=title,
            detail=detail,
            instance=request.url.path,
            slug=slug,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=body,
            media_type=PROBLEM_MEDIA_TYPE,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("[API] Unhandled exception on %s: %s", request.url.path, exc)
        lang = resolve_request_language(request)
        title, detail = localized_error_text(
            "INTERNAL_ERROR",
            lang,
            "Internal error",
            "An unexpected internal error occurred.",
        )
        body = build_problem_detail(
            status_code=500,
            code="INTERNAL_ERROR",
            title=title,
            detail=detail,
            instance=request.url.path,
            slug="internal-error",
        )
        return JSONResponse(status_code=500, content=body, media_type=PROBLEM_MEDIA_TYPE)
