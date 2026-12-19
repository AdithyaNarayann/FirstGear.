from datetime import date, datetime, time, timedelta, timezone

from fastapi import HTTPException

from app.core.config import settings


def utc_now() -> datetime:
    """Return current UTC timezone-aware timestamp."""
    return datetime.now(timezone.utc)


def business_today() -> date:
    """Return today's date in the configured business timezone."""
    return utc_now().astimezone(settings.business_tz).date()


def ensure_utc(dt: datetime, field_name: str = "timestamp") -> datetime:
    """Validate that a datetime is timezone-aware and convert it to UTC."""
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise HTTPException(
            status_code=422,
            detail=f"{field_name} must include timezone information",
        )
    return dt.astimezone(timezone.utc)


def to_business_tz(dt: datetime) -> datetime:
    """Convert an aware datetime to the configured business timezone."""
    return ensure_utc(dt).astimezone(settings.business_tz)


def local_date_bounds_to_utc(target_date: date) -> tuple[datetime, datetime]:
    """Return half-open [start, end) UTC bounds for a local calendar day."""
    tz = settings.business_tz
    local_start = datetime.combine(target_date, time.min, tzinfo=tz)
    local_end = datetime.combine(target_date + timedelta(days=1), time.min, tzinfo=tz)
    return local_start.astimezone(timezone.utc), local_end.astimezone(timezone.utc)


def local_date_range_to_utc(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    """Return half-open [start, end) UTC bounds covering inclusive [start_date, end_date]."""
    tz = settings.business_tz
    local_start = datetime.combine(start_date, time.min, tzinfo=tz)
    local_end = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=tz)
    return local_start.astimezone(timezone.utc), local_end.astimezone(timezone.utc)


def operating_window_for_date(target_date: date) -> tuple[datetime, datetime]:
    """Return operating [06:00, 20:00) UTC window for a local calendar day."""
    tz = settings.business_tz
    local_start = datetime.combine(
        target_date, time(settings.OPERATING_START_HOUR, 0), tzinfo=tz
    )
    local_end = datetime.combine(
        target_date, time(settings.OPERATING_END_HOUR, 0), tzinfo=tz
    )
    return local_start.astimezone(timezone.utc), local_end.astimezone(timezone.utc)
