from collections.abc import AsyncIterator
import contextlib

import anyio
import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.concurrency import contextmanager_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.context import demo_session_ctx
from app.core.security import decode_access_token
from app.db.session import get_db
from app.demo.manager import demo_session_manager
from app.modules.identity.models import User, UserRole


bearer_scheme = HTTPBearer(auto_error=False)


def _extract_bearer_token(request: Request) -> str | None:
    auth_header = request.headers.get("authorization")
    if not auth_header:
        return None
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


@contextlib.contextmanager
def open_real_db_for_request(request: Request):
    """Yield from the real PostgreSQL `get_db` dependency or its FastAPI test override."""
    override = request.app.dependency_overrides.get(get_db)
    target = override or get_db
    res = target()
    if hasattr(res, "__next__"):
        yield from res
    else:
        yield res


async def get_active_db(request: Request) -> AsyncIterator[Session]:
    """Route demo JWT requests to their isolated session DB and real requests to PostgreSQL."""
    token = _extract_bearer_token(request)
    if token is not None:
        try:
            payload = decode_access_token(token)
        except jwt.InvalidTokenError:
            try:
                unverified = jwt.decode(
                    token,
                    options={"verify_signature": False, "verify_exp": False},
                )
            except jwt.PyJWTError:
                unverified = {}
            if isinstance(unverified, dict) and unverified.get("is_demo") is True:
                raise HTTPException(
                    status_code=401,
                    detail="Demo session expired or invalid",
                )
            payload = None

        if isinstance(payload, dict) and payload.get("is_demo") is True:
            if not settings.DEMO_ISOLATION_ENABLED:
                raise HTTPException(
                    status_code=401,
                    detail="Demo session expired or invalid",
                )
            sid = payload.get("sid")
            session = demo_session_manager.acquire_session(
                sid if isinstance(sid, str) else None
            )
            if session is None:
                raise HTTPException(
                    status_code=401,
                    detail="Demo session expired or invalid",
                )

            acquired = False
            ctx_token = None
            demo_db: Session | None = None
            try:
                await anyio.to_thread.run_sync(session.semaphore.acquire)
                acquired = True
                ctx_token = demo_session_ctx.set(session)
                demo_db = session.session_factory()
                yield demo_db
            except Exception:
                if demo_db is not None:
                    with anyio.CancelScope(shield=True):
                        await anyio.to_thread.run_sync(demo_db.rollback)
                raise
            finally:
                try:
                    if demo_db is not None:
                        with anyio.CancelScope(shield=True):
                            await anyio.to_thread.run_sync(demo_db.close)
                finally:
                    if ctx_token is not None:
                        demo_session_ctx.reset(ctx_token)
                    if acquired:
                        session.semaphore.release()
                    demo_session_manager.release_session(session)
            return

    async with contextmanager_in_threadpool(open_real_db_for_request(request)) as db:
        yield db


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_active_db),
) -> User:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    active_demo = demo_session_ctx.get()
    if payload.get("is_demo") is True:
        if (
            not settings.DEMO_ISOLATION_ENABLED
            or active_demo is None
            or payload.get("sid") != active_demo.session_id
            or user_id != active_demo.user_id
        ):
            raise HTTPException(status_code=401, detail="Demo session expired or invalid")
    elif active_demo is not None:
        raise HTTPException(status_code=401, detail="Invalid session context")

    user = db.get(User, user_id)

    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid or inactive user")

    return user


def require_roles(*allowed_roles: UserRole):
    def role_checker(
        current_user: User = Depends(get_current_user),
    ) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail="Insufficient permissions",
            )
        return current_user

    return role_checker
