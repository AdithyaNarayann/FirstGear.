from collections import defaultdict, deque
import threading
import time

from fastapi import HTTPException, Request

from app.core.config import settings


class InMemoryRateLimiter:
    """Thread-safe sliding-window rate limiter for sensitive auth endpoints."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_attempts: int, window_seconds: int) -> None:
        if max_attempts <= 0:
            return
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= max_attempts:
                raise HTTPException(
                    status_code=429,
                    detail="Too many requests. Please try again shortly.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


login_rate_limiter = InMemoryRateLimiter()


def enforce_login_rate_limit(request: Request, email: str) -> None:
    client_host = request.client.host if request.client else "unknown"
    key = f"login:{client_host}:{email.lower()}"
    login_rate_limiter.check(
        key,
        settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
        settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    )
