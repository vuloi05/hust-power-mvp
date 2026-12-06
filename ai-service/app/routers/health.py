"""Health check router for Docker healthcheck and Nginx gateway."""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.db import db_manager

router = APIRouter(prefix="/api/v1/ai", tags=["ai-health"])


@router.get("/health")
async def ai_health() -> JSONResponse:
    db_up = await db_manager.ping()
    overall = "UP" if db_up else "DOWN"
    payload: dict[str, Any] = {
        "status": overall,
        "service": "ai-service",
        "timestamp": datetime.now(UTC).isoformat(),
    }
    return JSONResponse(status_code=200 if db_up else 503, content=payload)
