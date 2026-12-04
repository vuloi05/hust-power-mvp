"""Health check router for Docker healthcheck and Nginx gateway."""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.db import db_manager
from app.services.backend_client import backend_client
from app.services.config_service import config_service
from app.state import runtime_state

router = APIRouter(prefix="/api/v1/ai", tags=["ai-health"])


@router.get("/health")
async def ai_health() -> JSONResponse:
    db_up = await db_manager.ping()
    backend_up = await backend_client.check_health()
    cfg = await config_service.get_config()
    router_status = runtime_state.get_llm_router().get_status(cfg)

    providers_summary: dict[str, Any] = {}
    for name, p in (router_status.get("providers") or {}).items():
        providers_summary[name] = {
            "vendor": p["vendor"],
            "model": p["model"],
            "configuredKeys": p["configuredKeys"],
            "healthyKeys": p["healthyKeys"],
            "cooldownKeys": p["cooldownKeys"],
            "deadKeys": p["deadKeys"],
            "activeKeys": p["activeKeys"],
            "totalKeys": p["totalKeys"],
        }

    overall = "UP" if db_up else "DOWN"
    payload: dict[str, Any] = {
        "status": overall,
        "service": "ai-service",
        "db": "UP" if db_up else "DOWN",
        "backend": "UP" if backend_up else "DEGRADED",
        "providers": providers_summary,
        "timestamp": datetime.now(UTC).isoformat(),
    }
    return JSONResponse(status_code=200 if db_up else 503, content=payload)
