"""Async PostgreSQL connection pool manager using psycopg 3."""

import asyncio
import logging
import time
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.config import settings

logger = logging.getLogger("app.core.db")

_PING_TIMEOUT_SECONDS = 2.0
_PING_CACHE_TTL_SECONDS = 5.0


class DatabasePoolManager:
    """Singleton AsyncConnectionPool lifecycle manager."""

    _instance: "DatabasePoolManager | None" = None
    _pool: AsyncConnectionPool | None = None
    _init_lock: asyncio.Lock
    _ping_lock: asyncio.Lock
    _ping_clock: Callable[[], float]
    _last_ping_ok: bool | None
    _last_ping_at: float

    def __new__(cls) -> "DatabasePoolManager":
        if cls._instance is None:
            instance = super().__new__(cls)
            instance._init_lock = asyncio.Lock()
            instance._ping_lock = asyncio.Lock()
            instance._ping_clock = time.monotonic
            instance._last_ping_ok = None
            instance._last_ping_at = 0.0
            cls._instance = instance
        return cls._instance

    def reset_ping_cache(self) -> None:
        """Clear cached health probe result (used on pool lifecycle transitions and tests)."""
        self._last_ping_ok = None
        self._last_ping_at = 0.0

    async def initialize(self) -> None:
        if self._pool is not None:
            return
        async with self._init_lock:
            if self._pool is not None:
                return
            logger.info("[DB-Pool] Initializing AsyncConnectionPool (min=2, max=10, timeout=10.0s)")
            pool = AsyncConnectionPool(
                conninfo=settings.database_url,
                min_size=2,
                max_size=10,
                max_idle=300.0,
                max_lifetime=1800.0,
                timeout=10.0,
                check=AsyncConnectionPool.check_connection,
                open=False,
                kwargs={"autocommit": True},
            )
            try:
                await pool.open()
            except Exception:
                self._pool = None
                raise
            self._pool = pool
            self.reset_ping_cache()
            logger.info("[DB-Pool] AsyncConnectionPool opened")

    async def close(self) -> None:
        async with self._init_lock:
            self.reset_ping_cache()
            if self._pool is not None:
                logger.info("[DB-Pool] Closing AsyncConnectionPool")
                await self._pool.close()
                self._pool = None

    @property
    def is_initialized(self) -> bool:
        return self._pool is not None

    async def _ping_once(self) -> bool:
        async with self.connection() as conn, conn.cursor() as cur:
            await cur.execute("SELECT 1")
            row = await cur.fetchone()
            return bool(row and row[0] == 1)

    async def ping(self) -> bool:
        if self._pool is None:
            self.reset_ping_cache()
            return False

        now = self._ping_clock()
        if self._last_ping_ok is True and (now - self._last_ping_at) < _PING_CACHE_TTL_SECONDS:
            return True

        async with self._ping_lock:
            if self._pool is None:
                self.reset_ping_cache()
                return False
            now = self._ping_clock()
            if self._last_ping_ok is True and (now - self._last_ping_at) < _PING_CACHE_TTL_SECONDS:
                return True
            try:
                ok = await asyncio.wait_for(self._ping_once(), timeout=_PING_TIMEOUT_SECONDS)
            except Exception as exc:
                logger.warning("[DB-Pool] Ping failed: %s", exc)
                self._last_ping_ok = False
                self._last_ping_at = 0.0
                return False

            if ok:
                self._last_ping_ok = True
                self._last_ping_at = self._ping_clock()
            else:
                self._last_ping_ok = False
                self._last_ping_at = 0.0
            return ok

    @asynccontextmanager
    async def connection(self) -> AsyncGenerator[psycopg.AsyncConnection, None]:
        if self._pool is None:
            await self.initialize()
        if self._pool is None:
            raise RuntimeError("Database pool failed to initialize")
        async with self._pool.connection() as conn:
            yield conn

    @asynccontextmanager
    async def cursor(self, row_factory: Any = None) -> AsyncGenerator[psycopg.AsyncCursor[Any], None]:
        async with self.connection() as conn:
            if row_factory is not None:
                async with conn.cursor(row_factory=row_factory) as cur:
                    yield cur
            else:
                async with conn.cursor() as cur:
                    yield cur


db_manager = DatabasePoolManager()


@asynccontextmanager
async def get_db_connection() -> AsyncGenerator[psycopg.AsyncConnection, None]:
    async with db_manager.connection() as conn:
        yield conn


@asynccontextmanager
async def get_db_dict_cursor() -> AsyncGenerator[psycopg.AsyncCursor[dict[str, Any]], None]:
    async with db_manager.cursor(row_factory=dict_row) as cur:
        yield cur
