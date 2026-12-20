from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.modules.notifications.models import (
    NotificationChannel,
    NotificationStatus,
)


class NotificationResponse(BaseModel):
    id: int
    event_type: str
    channel: NotificationChannel
    recipient_user_id: int | None
    recipient_address: str
    subject: str | None
    body: str
    payload_json: dict | None
    status: NotificationStatus
    scheduled_for: datetime
    attempts: int
    max_attempts: int
    last_error: str | None
    provider_name: str | None
    sent_at: datetime | None
    acknowledged_at: datetime | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class NotificationListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[NotificationResponse]


class ProcessNotificationsResponse(BaseModel):
    processed: int
    sent: int
    retry_scheduled: int = 0
    failed: int


class ScanRemindersResponse(BaseModel):
    enqueued_lesson_reminders: int
    enqueued_licence_alerts: int
    enqueued_vehicle_alerts: int
    enqueued_payment_reminders: int
