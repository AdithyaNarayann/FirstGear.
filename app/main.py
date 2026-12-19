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

app = FastAPI(
    title="FirstGear Driving School API",
    description="Unified backend for FirstGear Driving School Management System (Pune)",
    version="1.0.0",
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
