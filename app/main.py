import asyncio
from contextlib import asynccontextmanager
import logging
import os
from uuid import uuid4

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.router import api_router
from app.core.config import settings
from app.core.context import client_ip_ctx, request_id_ctx
from app.core.exceptions import register_exception_handlers
from app.db import models as _all_models  # noqa: F401
from app.db.session import get_db
from app.demo.manager import demo_session_manager

logger = logging.getLogger("firstgear.app")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    worker_task: asyncio.Task | None = None
    demo_cleanup_task: asyncio.Task | None = None

    if settings.DEMO_ISOLATION_ENABLED:
        try:
            web_concurrency = int(os.getenv("WEB_CONCURRENCY", "1"))
        except ValueError:
            web_concurrency = 1
        if web_concurrency > 1:
            logger.warning(
                "WEB_CONCURRENCY=%s detected while DEMO_ISOLATION_ENABLED=True; "
                "in-memory demo sessions require a single worker (--workers 1).",
                web_concurrency,
            )

        await asyncio.to_thread(demo_session_manager.warmup)
        logger.info("Isolated demo canonical snapshot initialized")

        async def _demo_cleanup_loop() -> None:
            interval = max(5, settings.DEMO_CLEANUP_INTERVAL_SECONDS)
            while True:
                await asyncio.sleep(interval)
                try:
                    await asyncio.to_thread(
                        demo_session_manager.cleanup_expired_sessions
                    )
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception("Demo session cleanup cycle failed")

        demo_cleanup_task = asyncio.create_task(_demo_cleanup_loop())

    if settings.ENABLE_EMBEDDED_WORKER:
        from app.cli.notification_worker import run_worker_cycle

        async def _embedded_worker_loop() -> None:
            interval = max(5, settings.WORKER_POLL_INTERVAL_SECONDS)
            while True:
                try:
                    await asyncio.to_thread(run_worker_cycle)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception("Embedded notification worker cycle failed")
                await asyncio.sleep(interval)

        worker_task = asyncio.create_task(_embedded_worker_loop())
        logger.info("Embedded advisory-locked notification worker loop started")

    try:
        yield
    finally:
        if demo_cleanup_task is not None:
            demo_cleanup_task.cancel()
            try:
                await demo_cleanup_task
            except asyncio.CancelledError:
                pass
        if settings.DEMO_ISOLATION_ENABLED:
            demo_session_manager.clear_all()
        if worker_task is not None:
            worker_task.cancel()
            try:
                await worker_task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="FirstGear Driving School API",
    description="Unified backend for FirstGear Driving School Management System (Pune)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    req_id = request.headers.get("X-Request-ID") or uuid4().hex
    client_ip = request.client.host if request.client else None
    t1 = request_id_ctx.set(req_id)
    t2 = client_ip_ctx.set(client_ip)
    try:
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response
    finally:
        request_id_ctx.reset(t1)
        client_ip_ctx.reset(t2)


register_exception_handlers(app)


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "ok", "timezone": settings.BUSINESS_TIMEZONE}


@app.get("/db-check", tags=["Health"])
def database_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"database": "connected"}


app.include_router(api_router, prefix="/api/v1")
