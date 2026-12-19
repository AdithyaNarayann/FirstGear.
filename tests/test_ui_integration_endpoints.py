from datetime import datetime, timedelta, timezone

from app.modules.notifications.models import (
    NotificationChannel,
    NotificationOutbox,
)
from app.modules.notifications.service import enqueue_notification
from tests.conftest import auth_headers


def test_global_search_role_scoping(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Create a lead, student, vehicle, and instructor sharing a searchable substring "Kothrud"
    lead = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "Kothrud Prospect",
            "phone": "9811112222",
            "source": "phone",
            "vehicle_interest": "car",
        },
        headers=rec_hdrs,
    )
    assert lead.status_code == 201

    student_user = client.post(
        "/api/v1/auth/register",
        json={
            "email": "kothrud_learner@firstgear.com",
            "password": "Password@123",
            "full_name": "Kothrud Learner",
            "phone": "9811113333",
            "role": "student",
        },
    ).json()
    stu = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Kothrud Learner",
            "phone": "9811113333",
            "email": "kothrud_learner@firstgear.com",
        },
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/students/{stu['id']}/account",
        json={"user_id": student_user["id"]},
        headers=rec_hdrs,
    )

    # Create a second unrelated student that the first student must NOT find
    client.post(
        "/api/v1/students/",
        json={"full_name": "Kothrud OtherStudent", "phone": "9811114444"},
        headers=rec_hdrs,
    )

    veh_resp = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12KT9999",
            "vehicle_type": "dual_control_car",
            "brand": "Suzuki",
            "model": "Kothrud Edition",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    )
    assert veh_resp.status_code == 201, veh_resp.text

    # Unauthenticated blocked
    assert client.get("/api/v1/search/?q=Kothrud").status_code == 401

    # Staff sees lead, students, vehicle
    staff_search = client.get("/api/v1/search/?q=Kothrud", headers=rec_hdrs)
    assert staff_search.status_code == 200
    types = {r["type"] for r in staff_search.json()["results"]}
    assert "enquiry" in types
    assert "student" in types
    assert "vehicle" in types

    # Student only sees own student record (no leads, no other students, no vehicles)
    stu_hdrs = auth_headers(client, "kothrud_learner@firstgear.com", "Password@123")
    stu_search = client.get("/api/v1/search/?q=Kothrud", headers=stu_hdrs)
    assert stu_search.status_code == 200
    results = stu_search.json()["results"]
    assert all(r["type"] == "student" and r["id"] == stu["id"] for r in results)


def test_instructor_leave_request_and_review_workflow(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    client.post(
        "/api/v1/instructors/",
        json={
            "email": "leave_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Nikhil Joshi",
            "phone": "9810009999",
            "gender": "male",
            "licence_number": "MH12-L1",
            "licence_expiry": "2032-01-01",
            "experience_years": 4,
            "joining_date": "2023-01-01",
            "compensation_model": "per_lesson",
            "compensation_rate": "200.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    )
    inst_hdrs = auth_headers(client, "leave_inst@firstgear.com", "Password@123")

    start = datetime.now(timezone.utc) + timedelta(days=3)
    end = start + timedelta(hours=4)

    # Receptionist cannot call /leaves/request (only INSTRUCTOR owns self-request)
    forbidden_req = client.post(
        "/api/v1/scheduling/leaves/request",
        json={
            "leave_type": "casual",
            "start_at": start.isoformat(),
            "end_at": end.isoformat(),
            "reason": "Personal",
        },
        headers=rec_hdrs,
    )
    assert forbidden_req.status_code == 403

    # Instructor requests leave -> status pending
    leave_resp = client.post(
        "/api/v1/scheduling/leaves/request",
        json={
            "leave_type": "casual",
            "start_at": start.isoformat(),
            "end_at": end.isoformat(),
            "reason": "Family function",
        },
        headers=inst_hdrs,
    )
    assert leave_resp.status_code == 201
    leave = leave_resp.json()
    assert leave["status"] == "pending"

    # Instructor cannot approve their own leave
    self_approve = client.patch(
        f"/api/v1/scheduling/leaves/{leave['id']}/review",
        json={"approve": True},
        headers=inst_hdrs,
    )
    assert self_approve.status_code == 403

    # Staff approves leave
    approved = client.patch(
        f"/api/v1/scheduling/leaves/{leave['id']}/review",
        json={"approve": True},
        headers=rec_hdrs,
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"


def test_notification_acknowledge_and_batch_names(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    u1 = client.post(
        "/api/v1/auth/register",
        json={
            "email": "notif_u1@firstgear.com",
            "password": "Password@123",
            "full_name": "Notif Learner One",
            "role": "student",
        },
    ).json()
    u2 = client.post(
        "/api/v1/auth/register",
        json={
            "email": "notif_u2@firstgear.com",
            "password": "Password@123",
            "full_name": "Notif Learner Two",
            "role": "student",
        },
    ).json()

    db = TestSessionLocal()
    try:
        n: NotificationOutbox = enqueue_notification(
            db,
            event_type="payment_reminder",
            channel=NotificationChannel.IN_APP,
            recipient_user_id=u1["id"],
            recipient_address="notif_u1@firstgear.com",
            subject="Fee reminder",
            body="Please settle remaining balance",
        )
        db.commit()
        nid = n.id
    finally:
        db.close()

    u1_hdrs = auth_headers(client, "notif_u1@firstgear.com", "Password@123")
    u2_hdrs = auth_headers(client, "notif_u2@firstgear.com", "Password@123")

    # Another user cannot acknowledge someone else's notification (IDOR check)
    assert (
        client.post(f"/api/v1/notifications/{nid}/acknowledge", headers=u2_hdrs).status_code
        == 403
    )

    # Recipient can acknowledge cleanly
    ack = client.post(f"/api/v1/notifications/{nid}/acknowledge", headers=u1_hdrs)
    assert ack.status_code == 200
    assert ack.json()["acknowledged_at"] is not None

    # Verify batch student_name & invoice/enrollment enrichment
    stu = client.post(
        "/api/v1/students/",
        json={"full_name": "Enriched Learner", "phone": "9822334455"},
        headers=rec_hdrs,
    ).json()
    course = client.get("/api/v1/courses/", headers=rec_hdrs).json()[0]
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": stu["id"], "course_id": course["id"]},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/finance/invoices/from-enrollment/{enr['id']}",
        json={},
        headers=rec_hdrs,
    )

    enr_list = client.get(f"/api/v1/enrollments/?student_id={stu['id']}", headers=rec_hdrs).json()
    assert enr_list["items"][0]["student_name"] == "Enriched Learner"

    inv_list = client.get(f"/api/v1/finance/invoices?student_id={stu['id']}", headers=admin_hdrs).json()
    assert inv_list["items"][0]["student_name"] == "Enriched Learner"
