from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.core.timezone import utc_now
from app.modules.identity.models import User, UserRole
from app.modules.notifications.models import (
    NotificationOutbox,
    NotificationStatus,
)
from app.modules.notifications.schemas import (
    NotificationListResponse,
    NotificationResponse,
    ProcessNotificationsResponse,
    ScanRemindersResponse,
)
from app.modules.notifications.service import (
    process_due_notifications,
    retry_notification,
    scan_and_enqueue_reminders,
)

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.get("/", response_model=NotificationListResponse)
def list_notifications(
    status: NotificationStatus | None = None,
    event_type: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(NotificationOutbox)
    if current_user.role not in STAFF_ROLES:
        query = query.where(NotificationOutbox.recipient_user_id == current_user.id)
    if status is not None:
        query = query.where(NotificationOutbox.status == status)
    if event_type:
        query = query.where(NotificationOutbox.event_type == event_type.strip())

    query = query.order_by(
        NotificationOutbox.scheduled_for.desc(), NotificationOutbox.id.desc()
    )
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {"total": total, "page": page, "page_size": page_size, "items": items}


@router.post("/process-due", response_model=ProcessNotificationsResponse)
def trigger_process_due(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return process_due_notifications(db, limit=limit)


@router.post("/scan-reminders", response_model=ScanRemindersResponse)
def trigger_scan_reminders(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return scan_and_enqueue_reminders(db)


@router.post("/{notification_id}/retry", response_model=NotificationResponse)
def retry_single_notification(
    notification_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return retry_notification(db, notification_id)


@router.post("/{notification_id}/acknowledge", response_model=NotificationResponse)
def acknowledge_notification(
    notification_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    item = db.scalar(
        select(NotificationOutbox)
        .where(NotificationOutbox.id == notification_id)
        .with_for_update()
    )
    if not item:
        raise HTTPException(404, "Notification not found")
    if (
        current_user.role not in STAFF_ROLES
        and item.recipient_user_id != current_user.id
    ):
        raise HTTPException(403, "Not authorised to acknowledge this notification")
    if item.acknowledged_at is None:
        item.acknowledged_at = utc_now()
        db.commit()
        db.refresh(item)
    return item
