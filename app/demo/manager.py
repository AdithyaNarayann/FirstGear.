"""Thread-safe manager for isolated, TTL-expired in-memory demo sessions."""

from contextlib import contextmanager
from dataclasses import dataclass, field
import secrets
import sqlite3
import threading
import time
from typing import Iterator

from fastapi import HTTPException
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.context import demo_session_ctx
from app.core.security import verify_password
from app.core.timezone import business_today
from app.demo.seed import (
    DEMO_ACCOUNT_EMAILS,
    CanonicalDemoSnapshot,
    CanonicalDemoUser,
    build_canonical_demo_snapshot,
)
from app.demo.sqlite_dialect import create_demo_sqlite_db


@dataclass
class DemoSession:
    """Isolated temporary data store and concurrency guard for a single demo reviewer."""

    session_id: str
    email: str
    user_id: int
    role: str
    conn: sqlite3.Connection
    engine: Engine
    session_factory: sessionmaker[Session]
    doc_blobs: dict[str, bytes]
    created_at: float
    last_accessed_at: float
    semaphore: threading.Semaphore = field(default_factory=lambda: threading.Semaphore(1))
    active_requests: int = 0
    closed: bool = False


class DemoSessionManager:
    """Coordinates isolated per-reviewer demo sessions, canonical snapshot cloning, and TTL eviction."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._sessions: dict[str, DemoSession] = {}
        self._snapshot: CanonicalDemoSnapshot | None = None

    def is_demo_email(self, email: str) -> bool:
        return email.strip().lower() in DEMO_ACCOUNT_EMAILS

    def _get_snapshot(self) -> CanonicalDemoSnapshot:
        today = business_today()
        with self._lock:
            if self._snapshot is not None and self._snapshot.built_date == today:
                return self._snapshot
        # Build snapshot outside the main session lock? Keep template build serialized
        # so two concurrent first logins don't build it twice.
        with self._lock:
            if self._snapshot is None or self._snapshot.built_date != today:
                self._snapshot = build_canonical_demo_snapshot()
            return self._snapshot

    def warmup(self) -> None:
        self._get_snapshot()

    def authenticate_demo_user(self, email: str, password: str) -> CanonicalDemoUser:
        normalized = email.strip().lower()
        snapshot = self._get_snapshot()
        user = snapshot.users_by_email.get(normalized)
        if not user or not verify_password(password, user.password_hash):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Account is inactive")
        return user

    def get_canonical_user(self, email: str) -> CanonicalDemoUser | None:
        snapshot = self._get_snapshot()
        return snapshot.users_by_email.get(email.strip().lower())

    def create_session_for_user(self, user: CanonicalDemoUser) -> DemoSession:
        snapshot = self._get_snapshot()
        conn, engine, session_factory = create_demo_sqlite_db(
            serialized_bytes=snapshot.sqlite_bytes
        )
        doc_blobs = dict(snapshot.doc_blobs)
        session_id = secrets.token_urlsafe(24)
        now = time.monotonic()

        session = DemoSession(
            session_id=session_id,
            email=user.email,
            user_id=user.id,
            role=user.role.value,
            conn=conn,
            engine=engine,
            session_factory=session_factory,
            doc_blobs=doc_blobs,
            created_at=now,
            last_accessed_at=now,
        )

        to_dispose: list[DemoSession] = []
        with self._lock:
            to_dispose.extend(self._pop_expired_locked(now))
            max_sessions = max(1, settings.DEMO_MAX_ACTIVE_SESSIONS)
            while len(self._sessions) >= max_sessions:
                oldest_sid = min(
                    self._sessions,
                    key=lambda sid: self._sessions[sid].last_accessed_at,
                )
                victim = self._sessions.pop(oldest_sid)
                victim.closed = True
                if victim.active_requests == 0:
                    to_dispose.append(victim)
            self._sessions[session_id] = session

        for old in to_dispose:
            self._dispose_session(old)

        return session

    def acquire_session(self, session_id: str | None) -> DemoSession | None:
        if not session_id:
            return None
        now = time.monotonic()
        ttl = max(1, settings.DEMO_SESSION_TTL_SECONDS)
        expired_to_dispose: DemoSession | None = None

        with self._lock:
            session = self._sessions.get(session_id)
            if session is None or session.closed:
                return None
            if now - session.last_accessed_at > ttl:
                self._sessions.pop(session_id, None)
                session.closed = True
                if session.active_requests == 0:
                    expired_to_dispose = session
                session = None
            else:
                session.last_accessed_at = now
                session.active_requests += 1

        if expired_to_dispose is not None:
            self._dispose_session(expired_to_dispose)
        return session

    def release_session(self, session: DemoSession) -> None:
        dispose_now = False
        with self._lock:
            session.active_requests = max(0, session.active_requests - 1)
            if session.closed and session.active_requests == 0:
                dispose_now = True
        if dispose_now:
            self._dispose_session(session)

    def close_session(self, session_id: str | None) -> bool:
        if not session_id:
            return False
        victim: DemoSession | None = None
        dispose_now = False
        with self._lock:
            victim = self._sessions.pop(session_id, None)
            if victim is None:
                return False
            victim.closed = True
            dispose_now = victim.active_requests == 0
        if dispose_now:
            self._dispose_session(victim)
        return True

    def cleanup_expired_sessions(self) -> int:
        now = time.monotonic()
        with self._lock:
            expired = self._pop_expired_locked(now)
        for sess in expired:
            self._dispose_session(sess)
        return len(expired)

    def clear_all(self) -> None:
        to_dispose: list[DemoSession] = []
        with self._lock:
            for sess in self._sessions.values():
                sess.closed = True
                if sess.active_requests == 0:
                    to_dispose.append(sess)
            self._sessions.clear()
            self._snapshot = None
        for sess in to_dispose:
            self._dispose_session(sess)

    def active_session_count(self) -> int:
        now = time.monotonic()
        ttl = max(1, settings.DEMO_SESSION_TTL_SECONDS)
        with self._lock:
            return sum(
                1
                for sess in self._sessions.values()
                if not sess.closed and (now - sess.last_accessed_at <= ttl)
            )

    def _pop_expired_locked(self, now: float) -> list[DemoSession]:
        ttl = max(1, settings.DEMO_SESSION_TTL_SECONDS)
        expired_ids = [
            sid
            for sid, sess in self._sessions.items()
            if now - sess.last_accessed_at > ttl
        ]
        to_dispose: list[DemoSession] = []
        for sid in expired_ids:
            sess = self._sessions.pop(sid)
            sess.closed = True
            if sess.active_requests == 0:
                to_dispose.append(sess)
        return to_dispose

    @staticmethod
    def _dispose_session(session: DemoSession) -> None:
        try:
            session.doc_blobs.clear()
        except Exception:
            pass
        try:
            session.engine.dispose()
        except Exception:
            pass
        try:
            session.conn.close()
        except Exception:
            pass

    @contextmanager
    def use_session_db(self, session: DemoSession) -> Iterator[Session]:
        session.semaphore.acquire()
        ctx_token = demo_session_ctx.set(session)
        db = session.session_factory()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            try:
                db.close()
            finally:
                demo_session_ctx.reset(ctx_token)
                session.semaphore.release()


demo_session_manager = DemoSessionManager()
