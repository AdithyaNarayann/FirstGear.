from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import require_roles
from app.core.pagination import paginate_query
from app.core.timezone import local_date_range_to_utc
from app.db.session import get_db
from app.modules.audit.models import AuditLog
from app.modules.audit.schemas import AuditLogListResponse, AuditLogResponse
from app.modules.identity.models import User, UserRole

router = APIRouter()


@router.get("/", response_model=AuditLogListResponse)
def list_audit_logs(
    entity_type: str | None = None,
    entity_id: str | None = None,
    action: str | None = None,
    actor_user_id: int | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    query = select(AuditLog)
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type.strip())
    if entity_id:
        query = query.where(AuditLog.entity_id == entity_id.strip())
    if action:
        query = query.where(AuditLog.action == action.strip())
    if actor_user_id is not None:
        query = query.where(AuditLog.actor_user_id == actor_user_id)
    if start_date and end_date:
        if end_date < start_date:
            raise HTTPException(422, "end_date must be on or after start_date")
        start_utc, end_utc = local_date_range_to_utc(start_date, end_date)
        query = query.where(AuditLog.created_at >= start_utc, AuditLog.created_at < end_utc)
    elif start_date:
        start_utc, _ = local_date_range_to_utc(start_date, start_date)
        query = query.where(AuditLog.created_at >= start_utc)
    elif end_date:
        _, end_utc = local_date_range_to_utc(end_date, end_date)
        query = query.where(AuditLog.created_at < end_utc)

    query = query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {"total": total, "page": page, "page_size": page_size, "items": items}


@router.get("/{audit_id}", response_model=AuditLogResponse)
def get_audit_log(
    audit_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    entry = db.get(AuditLog, audit_id)
    if not entry:
        raise HTTPException(404, "Audit log entry not found")
    return entry
