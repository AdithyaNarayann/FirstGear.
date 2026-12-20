from datetime import timedelta
import logging

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import business_today, utc_now
from app.modules.notifications.models import (
    NotificationChannel,
    NotificationOutbox,
    NotificationStatus,
)
from app.modules.notifications.providers import (
    LoggingNotificationProvider,
    NotificationProvider,
    UnconfiguredExternalProvider,
    get_notification_provider,
)

logger = logging.getLogger("firstgear.notifications")


def enqueue_notification(
    db: Session,
    *,
    event_type: str,
    recipient_address: str,
    body: str,
    subject: str | None = None,
    channel: NotificationChannel = NotificationChannel.IN_APP,
    recipient_user_id: int | None = None,
    payload: dict | None = None,
    scheduled_for=None,
    idempotency_key: str | None = None,
) -> NotificationOutbox | None:
    """Insert an outbox item safely inside the caller's transaction."""
    if idempotency_key:
        existing = db.scalar(
            select(NotificationOutbox).where(
                NotificationOutbox.idempotency_key == idempotency_key
            )
        )
        if existing:
            return existing

    entry = NotificationOutbox(
        event_type=event_type,
        channel=channel,
        recipient_user_id=recipient_user_id,
        recipient_address=recipient_address,
        subject=subject,
        body=body,
        payload_json=payload,
        status=NotificationStatus.PENDING,
        scheduled_for=scheduled_for or utc_now(),
        idempotency_key=idempotency_key,
    )
    db.add(entry)
    return entry


def cancel_pending_notifications(db: Session, idempotency_prefix: str) -> int:
    rows = db.scalars(
        select(NotificationOutbox).where(
            NotificationOutbox.status == NotificationStatus.PENDING,
            NotificationOutbox.idempotency_key.like(f"{idempotency_prefix}%"),
        )
    ).all()
    for row in rows:
        row.status = NotificationStatus.CANCELLED
    return len(rows)


def process_due_notifications(
    db: Session,
    *,
    limit: int = 100,
    provider: NotificationProvider | None = None,
) -> dict:
    active_provider = provider or get_notification_provider()
    now = utc_now()

    due_items = db.scalars(
        select(NotificationOutbox)
        .where(
            NotificationOutbox.status.in_(
                [NotificationStatus.PENDING, NotificationStatus.RETRY_SCHEDULED]
            ),
            NotificationOutbox.attempts < NotificationOutbox.max_attempts,
            NotificationOutbox.scheduled_for <= now,
        )
        .order_by(NotificationOutbox.scheduled_for.asc(), NotificationOutbox.id.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
    ).all()

    sent_count = 0
    retry_scheduled_count = 0
    failed_count = 0

    for item in due_items:
        item.status = NotificationStatus.PROCESSING
        item.attempts += 1
        item.provider_name = active_provider.name
        db.flush()

        try:
            ok, err = active_provider.deliver(item)
        except Exception as exc:
            ok, err = False, str(exc)

        attempt_now = utc_now()
        if ok:
            item.status = NotificationStatus.SENT
            item.sent_at = attempt_now
            item.last_error = None
            sent_count += 1
        else:
            item.last_error = err or "Delivery failed"
            if item.attempts < item.max_attempts:
                item.status = NotificationStatus.RETRY_SCHEDULED
                item.scheduled_for = attempt_now + timedelta(minutes=5 * item.attempts)
                retry_scheduled_count += 1
            else:
                item.status = NotificationStatus.FAILED
                failed_count += 1

    db.commit()
    return {
        "processed": len(due_items),
        "sent": sent_count,
        "retry_scheduled": retry_scheduled_count,
        "failed": failed_count,
    }


def retry_notification(
    db: Session, notification_id: int, provider: NotificationProvider | None = None
) -> NotificationOutbox:
    item = db.scalar(
        select(NotificationOutbox)
        .where(NotificationOutbox.id == notification_id)
        .with_for_update()
    )
    if not item:
        raise HTTPException(404, "Notification not found")
    if item.status == NotificationStatus.SENT:
        raise HTTPException(409, "Notification is already sent")
    if item.status == NotificationStatus.CANCELLED:
        raise HTTPException(409, "Cancelled notification cannot be retried")

    active_provider = provider or get_notification_provider()
    item.status = NotificationStatus.PROCESSING
    item.attempts += 1
    if item.attempts > item.max_attempts:
        item.max_attempts = item.attempts
    item.provider_name = active_provider.name
    db.flush()

    try:
        ok, err = active_provider.deliver(item)
    except Exception as exc:
        ok, err = False, str(exc)

    attempt_now = utc_now()
    if ok:
        item.status = NotificationStatus.SENT
        item.sent_at = attempt_now
        item.last_error = None
    else:
        item.status = NotificationStatus.FAILED
        item.last_error = err or "Retry failed"

    db.commit()
    db.refresh(item)
    return item


def scan_and_enqueue_reminders(db: Session) -> dict:
    from app.modules.finance.models import Invoice, InvoiceStatus
    from app.modules.fleet.service import get_vehicle_expiry_alerts
    from app.modules.licensing.models import LicenceCase, LicenceStage
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus
    from app.modules.settings.service import get_school_settings
    from app.modules.students.models import Guardian, Student, StudentGuardian

    now = utc_now()
    today = business_today()
    lead_hours = get_school_settings(db).reminder_lead_hours
    horizon = now + timedelta(hours=lead_hours)

    lesson_count = 0
    upcoming_bookings = db.scalars(
        select(LessonBooking).where(
            LessonBooking.status.in_(
                [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
            ),
            LessonBooking.start_time > now,
            LessonBooking.start_time <= horizon,
        )
    ).all()
    for b in upcoming_bookings:
        student = db.get(Student, b.student_id) if b.student_id else None
        recipient = (student.email or student.phone) if student else "learner"
        key = f"lesson_reminder_24h:{b.id}:{int(b.start_time.timestamp())}"
        before = db.scalar(
            select(NotificationOutbox.id).where(
                NotificationOutbox.idempotency_key == key
            )
        )
        if not before:
            enqueue_notification(
                db,
                event_type="lesson_reminder_24h",
                recipient_user_id=student.user_id if student else None,
                recipient_address=recipient,
                subject=f"Reminder: Driving lesson {b.booking_number} upcoming",
                body=f"Your lesson {b.booking_number} is scheduled at {b.start_time.isoformat()}.",
                payload={"booking_id": b.id, "start_time": b.start_time.isoformat()},
                scheduled_for=now,
                idempotency_key=key,
            )
            lesson_count += 1

    ll_count = 0
    ll_cutoff = today + timedelta(days=30)
    expiring_cases = db.scalars(
        select(LicenceCase).where(
            LicenceCase.ll_expiry_date.is_not(None),
            LicenceCase.ll_expiry_date <= ll_cutoff,
            LicenceCase.stage.notin_(
                [LicenceStage.DL_ISSUED, LicenceStage.LL_EXPIRED]
            ),
        )
    ).all()
    for lc in expiring_cases:
        student = db.get(Student, lc.student_id)
        recipient = (student.email or student.phone) if student else "student"
        key = f"ll_expiry_alert:{lc.id}:{lc.ll_expiry_date.isoformat()}"
        if not db.scalar(
            select(NotificationOutbox.id).where(
                NotificationOutbox.idempotency_key == key
            )
        ):
            enqueue_notification(
                db,
                event_type="learner_licence_expiry",
                recipient_user_id=student.user_id if student else None,
                recipient_address=recipient,
                subject="Learner's Licence expiring soon",
                body=f"Learner's licence {lc.ll_number or lc.id} expires on {lc.ll_expiry_date.isoformat()}.",
                payload={"licence_case_id": lc.id},
                idempotency_key=key,
            )
            ll_count += 1
        if student:
            for g in db.scalars(
                select(Guardian)
                .join(StudentGuardian, StudentGuardian.guardian_id == Guardian.id)
                .where(
                    StudentGuardian.student_id == student.id,
                    StudentGuardian.can_receive_notifications.is_(True),
                )
            ).all():
                g_key = f"ll_expiry_alert:{lc.id}:{lc.ll_expiry_date.isoformat()}:guardian:{g.id}"
                if not db.scalar(
                    select(NotificationOutbox.id).where(
                        NotificationOutbox.idempotency_key == g_key
                    )
                ):
                    enqueue_notification(
                        db,
                        event_type="learner_licence_expiry_guardian",
                        recipient_user_id=g.user_id,
                        recipient_address=g.email or g.phone,
                        subject=f"Learner's Licence expiring soon ({student.full_name})",
                        body=f"{student.full_name}'s learner's licence expires on {lc.ll_expiry_date.isoformat()}.",
                        payload={"licence_case_id": lc.id, "student_id": student.id},
                        idempotency_key=g_key,
                    )
                    ll_count += 1

    veh_count = 0
    for alert_group in get_vehicle_expiry_alerts(db, days_ahead=30):
        for alert in alert_group["alerts"]:
            due_token = alert.get("due_date") or alert.get("due_odometer_km")
            key = f"vehicle_alert:{alert_group['vehicle_id']}:{alert['type']}:{due_token}"
            if not db.scalar(
                select(NotificationOutbox.id).where(
                    NotificationOutbox.idempotency_key == key
                )
            ):
                enqueue_notification(
                    db,
                    event_type="vehicle_compliance_due",
                    recipient_address="fleet@firstgear.com",
                    subject=f"{alert_group['registration_number']}: {alert['label']} due",
                    body=f"Vehicle {alert_group['registration_number']} has {alert['label']} due ({due_token}).",
                    payload={"vehicle_id": alert_group["vehicle_id"], **alert},
                    idempotency_key=key,
                )
                veh_count += 1

    pay_count = 0
    due_invoices = db.scalars(
        select(Invoice).where(
            Invoice.status.in_(
                [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID]
            ),
            Invoice.due_date.is_not(None),
            Invoice.due_date <= today,
        )
    ).all()
    for inv in due_invoices:
        outstanding = inv.total_amount - (inv.paid_amount - inv.refunded_amount)
        if outstanding <= 0:
            continue
        student = db.get(Student, inv.student_id)
        recipient = (student.email or student.phone) if student else "student"
        key = f"payment_reminder:{inv.id}:{today.isoformat()}"
        if not db.scalar(
            select(NotificationOutbox.id).where(
                NotificationOutbox.idempotency_key == key
            )
        ):
            enqueue_notification(
                db,
                event_type="payment_reminder",
                recipient_user_id=student.user_id if student else None,
                recipient_address=recipient,
                subject=f"Payment reminder for invoice {inv.invoice_number}",
                body=f"Outstanding balance of INR {outstanding} is due on invoice {inv.invoice_number}.",
                payload={"invoice_id": inv.id, "outstanding": str(outstanding)},
                idempotency_key=key,
            )
            pay_count += 1
        if student:
            for g in db.scalars(
                select(Guardian)
                .join(StudentGuardian, StudentGuardian.guardian_id == Guardian.id)
                .where(
                    StudentGuardian.student_id == student.id,
                    StudentGuardian.can_receive_notifications.is_(True),
                    StudentGuardian.can_view_payments.is_(True),
                )
            ).all():
                g_key = f"payment_reminder:{inv.id}:{today.isoformat()}:guardian:{g.id}"
                if not db.scalar(
                    select(NotificationOutbox.id).where(
                        NotificationOutbox.idempotency_key == g_key
                    )
                ):
                    enqueue_notification(
                        db,
                        event_type="payment_reminder_guardian",
                        recipient_user_id=g.user_id,
                        recipient_address=g.email or g.phone,
                        subject=f"Payment reminder for {student.full_name} ({inv.invoice_number})",
                        body=f"Outstanding balance of INR {outstanding} is due on invoice {inv.invoice_number}.",
                        payload={"invoice_id": inv.id, "student_id": student.id},
                        idempotency_key=g_key,
                    )
                    pay_count += 1

    db.commit()
    return {
        "enqueued_lesson_reminders": lesson_count,
        "enqueued_licence_alerts": ll_count,
        "enqueued_vehicle_alerts": veh_count,
        "enqueued_payment_reminders": pay_count,
    }
