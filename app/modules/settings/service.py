from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.identity.models import User
from app.modules.settings.models import SchoolSettings
from app.modules.settings.schemas import SchoolSettingsUpdate


def _default_row() -> SchoolSettings:
    now = utc_now()
    return SchoolSettings(
        id=1,
        school_name="FirstGear Driving School",
        extra_lesson_price=Decimal(str(settings.EXTRA_LESSON_PRICE)),
        default_tax_rate_percent=Decimal(str(settings.DEFAULT_TAX_RATE_PERCENT)),
        min_activation_payment_percent=Decimal(
            str(settings.MIN_ACTIVATION_PAYMENT_PERCENT)
        ),
        operating_start_hour=settings.OPERATING_START_HOUR,
        operating_end_hour=settings.OPERATING_END_HOUR,
        cancellation_cutoff_hours=settings.CANCELLATION_CUTOFF_HOURS,
        reminder_lead_hours=settings.REMINDER_LEAD_HOURS,
        pickup_buffer_minutes=settings.PICKUP_BUFFER_MINUTES,
        created_at=now,
        updated_at=now,
    )


def get_school_settings(db: Session) -> SchoolSettings:
    """Return the singleton SchoolSettings row or in-memory defaults without committing caller transactions."""
    row = db.get(SchoolSettings, 1)
    if row is not None:
        return row
    return _default_row()


def update_school_settings(
    db: Session,
    data: SchoolSettingsUpdate,
    actor: User,
) -> SchoolSettings:
    """Create/update persisted school operational & pricing settings with full audit log."""
    row = db.get(SchoolSettings, 1)
    if row is None:
        row = _default_row()
        db.add(row)
        db.flush()
    previous = {
        "school_name": row.school_name,
        "extra_lesson_price": str(row.extra_lesson_price),
        "default_tax_rate_percent": str(row.default_tax_rate_percent),
        "min_activation_payment_percent": str(row.min_activation_payment_percent),
        "operating_start_hour": row.operating_start_hour,
        "operating_end_hour": row.operating_end_hour,
        "cancellation_cutoff_hours": row.cancellation_cutoff_hours,
        "reminder_lead_hours": row.reminder_lead_hours,
        "pickup_buffer_minutes": row.pickup_buffer_minutes,
    }

    updates = data.model_dump(exclude_unset=True)
    new_start = updates.get("operating_start_hour", row.operating_start_hour)
    new_end = updates.get("operating_end_hour", row.operating_end_hour)
    if new_end <= new_start:
        raise HTTPException(
            422, "operating_end_hour must be strictly greater than operating_start_hour"
        )

    for key, val in updates.items():
        if key == "school_name" and val is not None:
            val = val.strip()
        setattr(row, key, val)
    row.updated_by_id = actor.id
    db.flush()

    record_audit(
        db,
        actor_user=actor,
        action="SCHOOL_SETTINGS_UPDATED",
        entity_type="school_settings",
        entity_id=row.id,
        previous_values=previous,
        new_values={k: getattr(row, k) for k in updates},
    )
    db.commit()
    db.refresh(row)
    return row
