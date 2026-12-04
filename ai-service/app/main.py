"""FastAPI application entry point, lifespan, CORS, GZip, and OWASP security headers."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.datastructures import Headers
from starlette.middleware.base import RequestResponseEndpoint
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import settings
from app.core.db import db_manager
from app.core.errors import register_exception_handlers
from app.core.http_client import http_client_manager
from app.core.llm_router import LlmRouter
from app.routers import admin, chat, health
from app.services.config_service import config_service
from app.state import runtime_state

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("app.main")

_NO_STORE_PREFIXES = (
    "/api/v1/ai/chat",
    "/api/v1/ai/history",
    "/api/v1/ai/actions",
    "/api/v1/ai/admin",
)


class StreamingSafeGZipMiddleware:
    """Bypass GZip buffering for SSE endpoints and text/event-stream responses."""

    def __init__(self, app: ASGIApp, minimum_size: int = 1000) -> None:
        self.app = app
        self._gzip = GZipMiddleware(app, minimum_size=minimum_size)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = str(scope.get("path") or "")
        accept = Headers(scope=scope).get("accept", "").lower()
        if path == "/api/v1/ai/chat" or "text/event-stream" in accept:
            await self.app(scope, receive, send)
            return
        await self._gzip(scope, receive, send)


async def _rtk_stats_persist_loop(llm_router: LlmRouter) -> None:
    while True:
        await asyncio.sleep(30)
        try:
            await llm_router.rtk.save_to_db()
        except Exception as exc:
            logger.debug("[RTK-Loop] Periodic persist skipped: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    logger.info("[Startup] Initializing HustPower AI Microservice...")
    await db_manager.initialize()
    http_client_manager.get_client()

    llm_router = LlmRouter()
    runtime_state.set_llm_router(llm_router)
    await llm_router.rtk.load_from_db()
    await config_service.get_config(force_refresh=True)

    rtk_task = asyncio.create_task(_rtk_stats_persist_loop(llm_router))
    try:
        yield
    finally:
        rtk_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await rtk_task
        await llm_router.rtk.save_to_db()
        await http_client_manager.close()
        await db_manager.close()
        logger.info("[Shutdown] HustPower AI Microservice stopped cleanly")


app = FastAPI(
    title="HustPower AI Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

register_exception_handlers(app)

app.add_middleware(StreamingSafeGZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept-Language"],
    expose_headers=["Retry-After", "X-RateLimit-Remaining"],
)


@app.middleware("http")
async def apply_security_headers(request: Request, call_next: RequestResponseEndpoint) -> Response:
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if any(request.url.path.startswith(prefix) for prefix in _NO_STORE_PREFIXES):
        content_type = response.headers.get("content-type", "").lower()
        if "text/event-stream" in content_type:
            response.headers["Cache-Control"] = "no-cache, no-store"
        else:
            response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(health.router)
app.include_router(chat.router)
app.include_router(admin.router)
