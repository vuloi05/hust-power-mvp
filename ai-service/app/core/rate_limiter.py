"""Per-role sliding-window RPM rate limiter returning RFC 9457 429 headers."""

import asyncio
import math
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass

from app.config import settings
from app.core.security import AiPrincipal


@dataclass(frozen=True, slots=True)
class RateLimitDecision:
    allowed: bool
    limit: int
    remaining: int
    retry_after_seconds: int


class RoleRateLimiter:
    """Sliding 60-second window limiter keyed by role + username/IP."""

    WINDOW_SECONDS = 60.0
    MAX_TRACKED_KEYS = 10_000

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self._clock: Callable[[], float] = clock or time.monotonic
        self._buckets: dict[str, deque[float]] = {}
        self._lock = asyncio.Lock()

    @staticmethod
    def resolve_limit(
        role: str,
        *,
        rpm_anonymous: int,
        rpm_student: int,
        rpm_staff: int,
        rpm_admin: int | None = None,
    ) -> int:
        if role == "ANONYMOUS":
            return max(1, rpm_anonymous)
        if role == "ROLE_STUDENT":
            return max(1, rpm_student)
        if role == "ROLE_STAFF":
            return max(1, rpm_staff)
        if role == "ROLE_ADMIN":
            return max(1, rpm_admin if rpm_admin is not None else settings.ADMIN_RATE_LIMIT_RPM)
        return max(1, rpm_anonymous)

    async def check(
        self,
        *,
        principal: AiPrincipal,
        client_ip: str,
        rpm_anonymous: int,
        rpm_student: int,
        rpm_staff: int,
        rpm_admin: int | None = None,
    ) -> RateLimitDecision:
        limit = self.resolve_limit(
            principal.role,
            rpm_anonymous=rpm_anonymous,
            rpm_student=rpm_student,
            rpm_staff=rpm_staff,
            rpm_admin=rpm_admin,
        )
        key = (
            f"anon:{client_ip}"
            if principal.role == "ANONYMOUS"
            else f"user:{principal.role}:{principal.username}"
        )
        now = self._clock()
        cutoff = now - self.WINDOW_SECONDS

        async with self._lock:
            if len(self._buckets) >= self.MAX_TRACKED_KEYS:
                self._prune_stale_unlocked(cutoff)
                while key not in self._buckets and len(self._buckets) >= self.MAX_TRACKED_KEYS:
                    oldest_key = next(iter(self._buckets))
                    del self._buckets[oldest_key]

            bucket = self._buckets.pop(key, None)
            if bucket is None:
                bucket = deque()
            self._buckets[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                oldest = bucket[0]
                retry_after = max(1, math.ceil(self.WINDOW_SECONDS - (now - oldest)))
                return RateLimitDecision(
                    allowed=False,
                    limit=limit,
                    remaining=0,
                    retry_after_seconds=retry_after,
                )

            bucket.append(now)
            remaining = max(0, limit - len(bucket))
            return RateLimitDecision(
                allowed=True,
                limit=limit,
                remaining=remaining,
                retry_after_seconds=0,
            )

    def _prune_stale_unlocked(self, cutoff: float) -> None:
        empty_keys: list[str] = []
        for bucket_key, dq in self._buckets.items():
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if not dq:
                empty_keys.append(bucket_key)
        for bucket_key in empty_keys:
            del self._buckets[bucket_key]

    def reset(self) -> None:
        self._buckets.clear()


rate_limiter = RoleRateLimiter()
