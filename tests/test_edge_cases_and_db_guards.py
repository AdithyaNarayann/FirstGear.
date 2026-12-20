from decimal import Decimal
import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.modules.notifications.models import (
    NotificationChannel,
    NotificationOutbox,
    NotificationStatus,
)
from app.modules.notifications.service import (
    LoggingNotificationProvider,
    UnconfiguredExternalProvider,
    enqueue_notification,
    process_due_notifications,
    retry_notification,
)
from tests.conftest import auth_headers


def test_db_trigger_blocks_negative_credit_balance(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "DB Trigger Student",
            "phone": "9812345670",
            "date_of_birth": "2000-01-01",
        },
        headers=rec_hdrs,
    ).json()
    course = client.get("/api/v1/courses/", headers=rec_hdrs).json()[0]
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student["id"], "course_id": course["id"]},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/enrollments/{enr['id']}/activate",
        json={"override_payment_check": True, "override_reason": "Test trigger"},
        headers=admin_hdrs,
    )
    credits = client.get(
        f"/api/v1/enrollments/{enr['id']}/credits", headers=rec_hdrs
    ).json()
    comp_id = credits[0]["component_id"]
    bal = credits[0]["balance"]

    db = TestSessionLocal()
    try:
        with pytest.raises(IntegrityError):
            db.execute(
                text(
                    "INSERT INTO credit_ledger (enrollment_id, enrollment_component_id, delta, reason) "
                    "VALUES (:eid, :cid, :delta, 'manual_adjustment')"
                ),
                {"eid": enr["id"], "cid": comp_id, "delta": -(bal + 1)},
            )
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_notification_outbox_failure_and_retry_and_document_validation(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Document upload validation: reject .exe and allow .png + authorized download
    student = client.post(
        "/api/v1/students/",
        json={"full_name": "Doc Student", "phone": "9811998877"},
        headers=rec_hdrs,
    ).json()

    bad_ext = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student["id"]),
            "document_type": "identity_proof",
        },
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        headers=rec_hdrs,
    )
    assert bad_ext.status_code == 422

    good_doc = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student["id"]),
            "document_type": "photograph",
        },
        files={"file": ("photo.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        headers=rec_hdrs,
    )
    assert good_doc.status_code == 201
    dl = client.get(
        f"/api/v1/documents/{good_doc.json()['id']}/download",
        headers=rec_hdrs,
    )
    assert dl.status_code == 200
    assert dl.content.startswith(b"\x89PNG")

    # Vehicle operating costs (fuel + manual expense + maintenance)
    veh = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12COST1",
            "vehicle_type": "scooter",
            "brand": "Honda",
            "model": "Activa",
            "transmission_type": "cvt",
            "fuel_type": "petrol",
        },
        headers=admin_hdrs,
    ).json()
    client.post(
        f"/api/v1/fleet/vehicles/{veh['id']}/fuel",
        json={"litres": "5.00", "cost": "520.00", "odometer_km": 1500},
        headers=rec_hdrs,
    )
    maint = client.post(
        f"/api/v1/fleet/vehicles/{veh['id']}/maintenance",
        json={"maintenance_type": "routine_service", "description": "Oil change"},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/fleet/maintenance/{maint['id']}/complete",
        json={"cost": "850.00"},
        headers=rec_hdrs,
    )
    costs = client.get(
        f"/api/v1/fleet/vehicles/{veh['id']}/operating-costs",
        headers=rec_hdrs,
    ).json()
    assert Decimal(costs["total_cost"]) == Decimal("1370.00")

    # Notification outbox: failing external provider -> FAILED -> retry with logging provider -> SENT
    db = TestSessionLocal()
    try:
        item = enqueue_notification(
            db,
            event_type="sms_test",
            channel=NotificationChannel.SMS,
            recipient_address="9811998877",
            body="Test SMS reminder",
            idempotency_key="retry-test-notif-1",
        )
        db.commit()
        db.refresh(item)
        notif_id = item.id

        res_fail = process_due_notifications(
            db, provider=UnconfiguredExternalProvider()
        )
        assert res_fail["retry_scheduled"] == 1
        refreshed = db.get(NotificationOutbox, notif_id)
        assert refreshed.status == NotificationStatus.RETRY_SCHEDULED
        assert refreshed.attempts == 1
        assert refreshed.last_error is not None

        # Exhaust remaining retries cleanly -> moves to FAILED
        for _ in range(2):
            refreshed.scheduled_for = refreshed.scheduled_for.replace(year=2020)
            db.commit()
            res_exhaust = process_due_notifications(
                db, provider=UnconfiguredExternalProvider()
            )
        refreshed = db.get(NotificationOutbox, notif_id)
        assert res_exhaust["failed"] == 1
        assert refreshed.status == NotificationStatus.FAILED
        assert refreshed.attempts == 3

        res_ok = retry_notification(
            db, notif_id, provider=LoggingNotificationProvider()
        )
        assert res_ok.status == NotificationStatus.SENT
        assert res_ok.attempts == 4
        assert res_ok.last_error is None
    finally:
        db.close()
