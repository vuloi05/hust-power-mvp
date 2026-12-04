"""Admin-only AI configuration, 9Router key pool status, and usage analytics endpoints."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request

from app.core.errors import ApiProblemError, localized_error_text, resolve_request_language
from app.core.security import AiPrincipal, verify_request_principal
from app.services.config_service import AiConfigUpdateRequest, AiConfigView, config_service
from app.services.usage_service import get_usage_analytics
from app.state import runtime_state

router = APIRouter(prefix="/api/v1/ai/admin", tags=["ai-admin"])


async def require_admin(request: Request) -> AiPrincipal:
    lang = resolve_request_language(request)
    principal = await verify_request_principal(request)
    if not principal.is_authenticated:
        title, detail = localized_error_text(
            "UNAUTHORIZED_STAFF",
            lang,
            "Authentication required",
            "Admin authentication is required.",
        )
        raise ApiProblemError(401, "UNAUTHORIZED_STAFF", title, detail, slug="unauthorized-staff")
    if principal.role != "ROLE_ADMIN":
        title, detail = localized_error_text(
            "FORBIDDEN_STUDENT_SCOPE",
            lang,
            "Forbidden",
            "Administrator role is required.",
        )
        raise ApiProblemError(403, "FORBIDDEN_STUDENT_SCOPE", title, detail, slug="forbidden-student-scope")
    return principal


@router.get("/config", response_model=AiConfigView, response_model_by_alias=True)
async def get_admin_ai_config(
    _admin: Annotated[AiPrincipal, Depends(require_admin)],
) -> AiConfigView:
    return await config_service.get_config(force_refresh=True)


@router.put("/config", response_model=AiConfigView, response_model_by_alias=True)
async def update_admin_ai_config(
    body: AiConfigUpdateRequest,
    admin: Annotated[AiPrincipal, Depends(require_admin)],
) -> AiConfigView:
    return await config_service.update_config(body, updated_by=admin.username)


@router.get("/router-status")
async def get_router_status(
    _admin: Annotated[AiPrincipal, Depends(require_admin)],
) -> dict[str, Any]:
    cfg = await config_service.get_config(force_refresh=True)
    return runtime_state.get_llm_router().get_status(cfg)


@router.get("/usage")
async def get_admin_usage(
    _admin: Annotated[AiPrincipal, Depends(require_admin)],
    range: Annotated[Literal["24h", "7d", "30d"], Query()] = "24h",
) -> dict[str, Any]:
    return await get_usage_analytics(range)
