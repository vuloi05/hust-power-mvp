"""Shared keep-alive HTTPX AsyncClient manager."""

import logging

import httpx

logger = logging.getLogger("app.core.http_client")


class HttpClientManager:
    """Singleton pooled HTTP client for LLM providers and backend REST calls."""

    _instance: "HttpClientManager | None" = None
    _client: httpx.AsyncClient | None = None

    def __new__(cls) -> "HttpClientManager":
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            limits = httpx.Limits(
                max_keepalive_connections=20,
                max_connections=100,
                keepalive_expiry=120.0,
            )
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=10.0, read=120.0, write=30.0, pool=10.0),
                limits=limits,
                follow_redirects=False,
            )
            logger.info("[HTTP-Client] Shared AsyncClient initialized")
        return self._client

    async def close(self) -> None:
        if self._client is not None and not self._client.is_closed:
            try:
                await self._client.aclose()
            except Exception as exc:
                logger.debug("[HTTP-Client] Error closing AsyncClient: %s", exc)
            finally:
                self._client = None


http_client_manager = HttpClientManager()
