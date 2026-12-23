import logging
import smtplib
from email.message import EmailMessage
from typing import Protocol

import httpx

from app.core.config import settings
from app.core.context import demo_session_ctx
from app.modules.notifications.models import (
    NotificationChannel,
    NotificationOutbox,
)

logger = logging.getLogger("firstgear.notifications")


class NotificationProvider(Protocol):
    name: str

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        ...


class LoggingNotificationProvider:
    """Development logging provider that records delivery attempts without external SMS/email side-effects."""

    name = "logging_dev"

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        logger.info(
            "[DEV NOTIFICATION][%s] to=%s (%s) subject=%s body=%s",
            item.channel.value,
            item.recipient_address,
            item.event_type,
            item.subject,
            item.body,
        )
        return True, None


class UnconfiguredExternalProvider:
    """Marks external channel delivery as failed when real external credentials are requested but missing."""

    name = "external_unconfigured"

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        return (
            False,
            f"External {item.channel.value} provider credentials are not configured",
        )


class SmtpEmailProvider:
    """Delivers email notifications using configured SMTP credentials."""

    name = "smtp_email"

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        if not settings.SMTP_HOST:
            return False, "SMTP_HOST is not configured"
        if "@" not in (item.recipient_address or ""):
            return False, "Recipient address is not a valid email for SMTP delivery"

        msg = EmailMessage()
        msg["Subject"] = item.subject or f"FirstGear Notice: {item.event_type}"
        msg["From"] = settings.SMTP_FROM_EMAIL
        msg["To"] = item.recipient_address
        msg.set_content(item.body)

        try:
            with smtplib.SMTP(
                settings.SMTP_HOST, settings.SMTP_PORT, timeout=10
            ) as client:
                if settings.SMTP_USE_TLS:
                    client.starttls()
                if settings.SMTP_USER and settings.SMTP_PASSWORD:
                    client.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                client.send_message(msg)
            return True, None
        except Exception as exc:
            return False, f"SMTP delivery failed: {exc}"


class TwilioNotificationProvider:
    """Delivers SMS and WhatsApp notifications using Twilio REST API."""

    name = "twilio"

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        if not settings.TWILIO_ACCOUNT_SID or not settings.TWILIO_AUTH_TOKEN:
            return False, "Twilio credentials are not configured"

        is_wa = item.channel == NotificationChannel.WHATSAPP
        sender = (
            settings.TWILIO_WHATSAPP_FROM if is_wa else settings.TWILIO_SMS_FROM
        )
        if not sender:
            return False, f"Twilio sender missing for {item.channel.value}"

        recipient = item.recipient_address.strip()
        if is_wa and not recipient.startswith("whatsapp:"):
            recipient = f"whatsapp:{recipient}"
        from_val = (
            sender
            if (not is_wa or sender.startswith("whatsapp:"))
            else f"whatsapp:{sender}"
        )

        url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json"
        try:
            resp = httpx.post(
                url,
                data={
                    "From": from_val,
                    "To": recipient,
                    "Body": (
                        f"{item.subject}\n{item.body}"
                        if item.subject
                        else item.body
                    ),
                },
                auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
                timeout=10.0,
            )
            if 200 <= resp.status_code < 300:
                return True, None
            return False, f"Twilio HTTP {resp.status_code}: {resp.text[:250]}"
        except Exception as exc:
            return False, f"Twilio delivery error: {exc}"


class WebhookNotificationProvider:
    """Posts structured notification events to an external HTTP webhook."""

    name = "webhook"

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        if not settings.WEBHOOK_NOTIFICATION_URL:
            return False, "WEBHOOK_NOTIFICATION_URL is not configured"
        try:
            resp = httpx.post(
                settings.WEBHOOK_NOTIFICATION_URL,
                json={
                    "id": item.id,
                    "event_type": item.event_type,
                    "channel": item.channel.value,
                    "recipient_address": item.recipient_address,
                    "subject": item.subject,
                    "body": item.body,
                    "payload": item.payload_json,
                },
                timeout=10.0,
            )
            if 200 <= resp.status_code < 300:
                return True, None
            return False, f"Webhook HTTP {resp.status_code}: {resp.text[:250]}"
        except Exception as exc:
            return False, f"Webhook delivery error: {exc}"


class MultiChannelProvider:
    """Routes each outbox item to SMTP, Twilio, or In-App handling based on channel."""

    name = "configured_multi"

    def __init__(self) -> None:
        self._email = SmtpEmailProvider()
        self._twilio = TwilioNotificationProvider()
        self._webhook = WebhookNotificationProvider()
        self._logging = LoggingNotificationProvider()

    def deliver(self, item: NotificationOutbox) -> tuple[bool, str | None]:
        if item.channel == NotificationChannel.IN_APP:
            return self._logging.deliver(item)
        if item.channel == NotificationChannel.EMAIL:
            return self._email.deliver(item)
        if item.channel in (
            NotificationChannel.SMS,
            NotificationChannel.WHATSAPP,
        ):
            return self._twilio.deliver(item)
        if settings.WEBHOOK_NOTIFICATION_URL:
            return self._webhook.deliver(item)
        return self._logging.deliver(item)


def get_notification_provider() -> NotificationProvider:
    if demo_session_ctx.get() is not None:
        # Never send external SMTP/SMS/webhook notifications during isolated demo sessions
        return LoggingNotificationProvider()
    mode = (settings.NOTIFICATION_PROVIDER or "logging").strip().lower()
    if mode == "external_strict":
        return UnconfiguredExternalProvider()
    if mode == "smtp":
        return SmtpEmailProvider()
    if mode == "twilio":
        return TwilioNotificationProvider()
    if mode == "webhook":
        return WebhookNotificationProvider()
    if mode == "multi":
        return MultiChannelProvider()
    return LoggingNotificationProvider()
