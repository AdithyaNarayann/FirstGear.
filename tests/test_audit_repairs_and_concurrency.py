import base64
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import struct
import threading
import zlib

from fastapi.testclient import TestClient

from app.cli import notification_worker
from app.core.config import settings
from app.main import app
from app.modules.notifications.models import (
    NotificationChannel,
    NotificationOutbox,
    NotificationStatus,
)
from app.modules.notifications.providers import (
    MultiChannelProvider,
    SmtpEmailProvider,
    TwilioNotificationProvider,
    WebhookNotificationProvider,
)
from app.modules.notifications.service import enqueue_notification
from tests.conftest import auth_headers


def _make_png_data_url() -> str:
    def _chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack("!IIBBBBB", 64, 32, 8, 2, 0, 0, 0)
    raw = b"".join(
        b"\x00" + bytes(((x * 7 + y * 13) % 251) for x in range(64 * 3))
        for y in range(32)
    )
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(raw))
        + _chunk(b"IEND", b"")
    )
    return "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")


def _register_and_activate_student(
    client: TestClient,
    admin_hdrs: dict,
    rec_hdrs: dict,
    *,
    email: str,
    full_name: str,
    phone: str,
    course_code: str = "CAR_LEARNER",
    requires_pickup: bool = False,
    pickup_address: str | None = None,
    pay_key: str = "pay-1",
):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "Password@123",
            "full_name": full_name,
            "phone": phone,
            "role": "student",
        },
    )
    assert reg.status_code == 201, reg.text
    user_id = reg.json()["id"]
    hdrs = auth_headers(client, email, "Password@123")

    stu = client.post(
        "/api/v1/students/",
        json={
            "full_name": full_name,
            "phone": phone,
            "email": email,
            "date_of_birth": "2002-05-15",
            "requires_pickup": requires_pickup,
            "pickup_address": pickup_address,
        },
        headers=rec_hdrs,
    )
    assert stu.status_code == 201, stu.text
    student = stu.json()

    lnk = client.post(
        f"/api/v1/students/{student['id']}/account",
        json={"user_id": user_id},
        headers=rec_hdrs,
    )
    assert lnk.status_code == 200, lnk.text

    courses = client.get("/api/v1/courses/", headers=admin_hdrs).json()
    course = [c for c in courses if c["code"] == course_code][0]
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student["id"], "course_id": course["id"]},
        headers=rec_hdrs,
    ).json()
    inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{enr['id']}",
        json={"tax_rate_percent": "18.00", "is_taxable": True},
        headers=rec_hdrs,
    ).json()
    pay = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": inv["total_amount"],
            "payment_method": "upi",
            "idempotency_key": pay_key,
        },
        headers=rec_hdrs,
    )
    assert pay.status_code == 201, pay.text
    credits = client.get(
        f"/api/v1/enrollments/{enr['id']}/credits", headers=rec_hdrs
    ).json()
    return {
        "user_id": user_id,
        "headers": hdrs,
        "student": student,
        "enrollment": enr,
        "invoice": inv,
        "credits": credits,
    }


def _create_instructor_with_shift(
    client: TestClient,
    admin_hdrs: dict,
    rec_hdrs: dict,
    *,
    email: str,
    full_name: str,
    phone: str,
    licence_number: str,
    categories: list[str],
    gender: str = "female",
):
    inst = client.post(
        "/api/v1/instructors/",
        json={
            "email": email,
            "password": "Password@123",
            "full_name": full_name,
            "phone": phone,
            "gender": gender,
            "licence_number": licence_number,
            "licence_expiry": "2033-01-01",
            "experience_years": 6,
            "joining_date": "2024-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "350.00",
            "vehicle_categories": categories,
        },
        headers=admin_hdrs,
    )
    assert inst.status_code == 201, inst.text
    inst_data = inst.json()
    for dow in range(7):
        sh = client.post(
            "/api/v1/scheduling/shifts",
            json={
                "instructor_id": inst_data["id"],
                "shift_type": "morning",
                "day_of_week": dow,
                "start_time": "06:00:00",
                "end_time": "14:00:00",
            },
            headers=rec_hdrs,
        )
        assert sh.status_code == 201, sh.text
    return inst_data


def test_classroom_scheduling_capacity_cross_mode_and_concurrent_seat_race(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst = _create_instructor_with_shift(
        client,
        admin_hdrs,
        rec_hdrs,
        email="theory_inst@firstgear.com",
        full_name="Theory Instructor",
        phone="9822100001",
        licence_number="MH12-TH-1",
        categories=["dual_control_car", "other"],
    )
    car = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12TH001",
            "vehicle_type": "dual_control_car",
            "brand": "Maruti",
            "model": "Swift",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    room = client.post(
        "/api/v1/scheduling/classrooms",
        json={
            "code": "CAP-ROOM-2",
            "name": "Small Theory Room",
            "capacity": 2,
            "location": "Floor 2",
        },
        headers=rec_hdrs,
    )
    assert room.status_code == 201, room.text
    room_id = room.json()["id"]

    s1 = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="cls_s1@firstgear.com", full_name="Class Learner 1", phone="9822100011",
        course_code="TWO_WHEELER", pay_key="cls-p1",
    )
    s2 = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="cls_s2@firstgear.com", full_name="Class Learner 2", phone="9822100012",
        course_code="TWO_WHEELER", pay_key="cls-p2",
    )
    s3 = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="cls_s3@firstgear.com", full_name="Class Learner 3", phone="9822100013",
        course_code="CAR_LEARNER", pay_key="cls-p3",
    )

    slots = client.get(
        "/api/v1/scheduling/available-slots",
        params={
            "target_date": "2027-06-10",
            "duration_minutes": 60,
            "session_type": "road_signs_class",
            "classroom_id": room_id,
            "instructor_id": inst["id"],
        },
        headers=s1["headers"],
    )
    assert slots.status_code == 200, slots.text
    assert len(slots.json()) > 0
    assert room_id in slots.json()[0]["available_classroom_ids"]
    assert slots.json()[0]["available_vehicle_ids"] == []

    rs_comp1 = [c for c in s1["credits"] if c["component_type"] == "road_signs_class"][0]["component_id"]
    rs_comp2 = [c for c in s2["credits"] if c["component_type"] == "road_signs_class"][0]["component_id"]
    # s3 uses TWO_WHEELER below for capacity race; give s3 TWO_WHEELER as well or test CAR_LEARNER theory + driving!
    drive_comp3 = [c for c in s3["credits"] if c["component_type"] == "driving_lesson"][0]["component_id"]
    tw_course = [c for c in client.get("/api/v1/courses/", headers=admin_hdrs).json() if c["code"] == "TWO_WHEELER"][0]
    s3_tw_enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": s3["student"]["id"], "course_id": tw_course["id"]},
        headers=rec_hdrs,
    ).json()
    s3_tw_inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{s3_tw_enr['id']}",
        json={"tax_rate_percent": "18.00", "is_taxable": True},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/finance/invoices/{s3_tw_inv['id']}/payments",
        json={"amount": s3_tw_inv["total_amount"], "payment_method": "upi", "idempotency_key": "cls-p3-tw"},
        headers=rec_hdrs,
    )
    s3_tw_credits = client.get(
        f"/api/v1/enrollments/{s3_tw_enr['id']}/credits", headers=rec_hdrs
    ).json()
    rs_comp3 = [c for c in s3_tw_credits if c["component_type"] == "road_signs_class"][0]["component_id"]

    # 1. Book learner 1 into 09:00 classroom session (no vehicle assigned)
    b1 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s1["enrollment"]["id"],
            "enrollment_component_id": rs_comp1,
            "start_time": "2027-06-10T09:00:00+05:30",
            "instructor_id": inst["id"],
            "classroom_id": room_id,
        },
        headers=s1["headers"],
    )
    assert b1.status_code == 201, b1.text
    assert b1.json()["vehicle_id"] is None
    assert b1.json()["classroom_id"] == room_id
    assert b1.json()["session_type"] == "road_signs_class"

    # 2. Cross-mode exclusion: same instructor CANNOT teach an individual driving lesson at 09:00
    cross_conflict = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s3["enrollment"]["id"],
            "enrollment_component_id": drive_comp3,
            "start_time": "2027-06-10T09:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
        },
        headers=rec_hdrs,
    )
    assert cross_conflict.status_code == 409, cross_conflict.text

    # 3. Concurrent race between learner 2 and learner 3 for the 1 remaining seat (capacity=2)
    barrier = threading.Barrier(2)

    def race_seat(args):
        enr_id, comp_id, hdrs = args
        with TestClient(app) as local_client:
            barrier.wait()
            return local_client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_id,
                    "enrollment_component_id": comp_id,
                    "start_time": "2027-06-10T09:00:00+05:30",
                    "instructor_id": inst["id"],
                    "classroom_id": room_id,
                },
                headers=hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(
            pool.map(
                race_seat,
                [
                    (s2["enrollment"]["id"], rs_comp2, s2["headers"]),
                    (s3_tw_enr["id"], rs_comp3, s3["headers"]),
                ],
            )
        )
    assert outcomes.count(201) == 1, f"Classroom capacity exceeded: {outcomes}"
    assert outcomes.count(409) == 1


def test_pickup_travel_buffer_constraints_and_patch(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst = _create_instructor_with_shift(
        client,
        admin_hdrs,
        rec_hdrs,
        email="pickup_inst@firstgear.com",
        full_name="Pickup Instructor",
        phone="9822200001",
        licence_number="MH12-PK-1",
        categories=["dual_control_car"],
    )
    car = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12PK001",
            "vehicle_type": "dual_control_car",
            "brand": "Tata",
            "model": "Altroz",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    s1 = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="pk_s1@firstgear.com", full_name="Pickup S1", phone="9822200011",
        requires_pickup=True, pickup_address="Baner High Street", pay_key="pk-p1",
    )
    s2 = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="pk_s2@firstgear.com", full_name="Pickup S2", phone="9822200012",
        requires_pickup=True, pickup_address="Aundh ITI Road", pay_key="pk-p2",
    )

    # First-slot 06:00 pickup still permitted
    first_pk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s1["enrollment"]["id"],
            "start_time": "2027-06-12T06:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
            "pickup_required": True,
            "pickup_address": "Baner High Street",
        },
        headers=s1["headers"],
    )
    assert first_pk.status_code == 201, first_pk.text
    assert first_pk.json()["pickup_buffer_minutes"] == 15

    # Book 08:00-08:45 (no pickup)
    base_bk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s1["enrollment"]["id"],
            "start_time": "2027-06-12T08:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
            "pickup_required": False,
        },
        headers=s1["headers"],
    )
    assert base_bk.status_code == 201, base_bk.text

    # Adjacent 08:45 WITH pickup needs [08:30, 09:30) -> conflicts with [08:00, 08:45)!
    tight_pk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s2["enrollment"]["id"],
            "start_time": "2027-06-12T08:45:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
            "pickup_required": True,
            "pickup_address": "Aundh ITI Road",
        },
        headers=s2["headers"],
    )
    assert tight_pk.status_code == 409, tight_pk.text

    # Adjacent 08:45 WITHOUT pickup -> [08:45, 09:30) fits cleanly
    adj_bk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s2["enrollment"]["id"],
            "start_time": "2027-06-12T08:45:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
            "pickup_required": False,
        },
        headers=s2["headers"],
    )
    assert adj_bk.status_code == 201, adj_bk.text

    # Attempting to toggle pickup ON afterward for adjacent 08:45 must also fail safely
    patch_fail = client.patch(
        f"/api/v1/scheduling/bookings/{adj_bk.json()['id']}/pickup",
        json={"pickup_required": True, "pickup_address": "Aundh ITI Road"},
        headers=s2["headers"],
    )
    assert patch_fail.status_code == 409, patch_fail.text

    # A 10:00 booking with gap before it CAN toggle pickup via PATCH /pickup
    gap_bk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": s2["enrollment"]["id"],
            "start_time": "2027-06-12T10:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car["id"],
            "pickup_required": False,
        },
        headers=s2["headers"],
    ).json()
    patch_ok = client.patch(
        f"/api/v1/scheduling/bookings/{gap_bk['id']}/pickup",
        json={"pickup_required": True, "pickup_address": "Aundh Gate 2"},
        headers=s2["headers"],
    )
    assert patch_ok.status_code == 200, patch_ok.text
    assert patch_ok.json()["pickup_buffer_minutes"] == 15
    assert patch_ok.json()["pickup_address"] == "Aundh Gate 2"


def test_maintenance_window_manual_reassignment_and_instructor_context(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst = _create_instructor_with_shift(
        client,
        admin_hdrs,
        rec_hdrs,
        email="maint_inst@firstgear.com",
        full_name="Maint Instructor",
        phone="9822300001",
        licence_number="MH12-MT-1",
        categories=["dual_control_car"],
    )
    inst_hdrs = auth_headers(client, "maint_inst@firstgear.com", "Password@123")
    car1 = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12MT001",
            "vehicle_type": "dual_control_car",
            "brand": "Hyundai",
            "model": "i20",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()
    car2 = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12MT002",
            "vehicle_type": "dual_control_car",
            "brand": "Maruti",
            "model": "Baleno",
            "transmission_type": "manual",
            "fuel_type": "cng",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    stu = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="mt_stu@firstgear.com", full_name="Maint Learner", phone="9822300011",
        pay_key="mt-p1",
    )

    bk = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": stu["enrollment"]["id"],
            "start_time": "2027-06-15T11:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": car1["id"],
        },
        headers=rec_hdrs,
    ).json()

    # Instructor prep context endpoint returns student profile, credits & history
    ctx = client.get(
        f"/api/v1/scheduling/bookings/{bk['id']}/context", headers=inst_hdrs
    )
    assert ctx.status_code == 200, ctx.text
    assert ctx.json()["student_name"] == "Maint Learner"
    assert ctx.json()["remaining_component_credits"] is not None

    # Schedule maintenance window over car1 covering 10:00-13:00 on 2027-06-15
    sched_m = client.post(
        f"/api/v1/fleet/vehicles/{car1['id']}/maintenance",
        json={
            "maintenance_type": "routine_service",
            "description": "Brake pad service",
            "vendor_name": "Kothrud Auto Works",
            "estimated_cost": "2200.00",
            "scheduled_start_at": "2027-06-15T10:00:00+05:30",
            "scheduled_end_at": "2027-06-15T13:00:00+05:30",
            "mark_vehicle_in_maintenance": False,
        },
        headers=rec_hdrs,
    )
    assert sched_m.status_code == 201, sched_m.text
    maint_rec = sched_m.json()
    assert bk["id"] in maint_rec["affected_booking_ids"]
    assert maint_rec["availability_block_id"] is not None

    # Manual reassignment keeping car1 MUST fail (car1 blocked over 10:00-13:00)
    bad_reassign = client.post(
        f"/api/v1/scheduling/bookings/{bk['id']}/reassign",
        json={"vehicle_id": car1["id"]},
        headers=rec_hdrs,
    )
    assert bad_reassign.status_code == 409, bad_reassign.text

    # Reassign cleanly to car2 at the exact same slot
    ok_reassign = client.post(
        f"/api/v1/scheduling/bookings/{bk['id']}/reassign",
        json={"vehicle_id": car2["id"], "notes": "Swapped to spare Baleno"},
        headers=rec_hdrs,
    )
    assert ok_reassign.status_code == 200, ok_reassign.text
    assert ok_reassign.json()["vehicle_id"] == car2["id"]
    assert ok_reassign.json()["needs_reassignment"] is False

    # List fleet maintenance + complete with real actual cost
    all_m = client.get("/api/v1/fleet/maintenance", headers=rec_hdrs).json()
    assert any(m["id"] == maint_rec["id"] for m in all_m)

    comp = client.post(
        f"/api/v1/fleet/maintenance/{maint_rec['id']}/complete",
        json={
            "cost": "1850.50",
            "odometer_km": 12450,
            "vendor_name": "Kothrud Auto Works",
            "notes": "Front pads replaced cleanly",
            "mark_vehicle_available": True,
        },
        headers=rec_hdrs,
    )
    assert comp.status_code == 200, comp.text
    assert Decimal(comp.json()["cost"]) == Decimal("1850.50")

    veh_costs = client.get(
        f"/api/v1/fleet/vehicles/{car1['id']}/operating-costs", headers=rec_hdrs
    ).json()
    assert Decimal(veh_costs["total_cost"]) == Decimal("1850.50")


def test_account_linking_self_edit_and_canvas_esign(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    u_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "link_cand@firstgear.com",
            "password": "Password@123",
            "full_name": "Link Candidate",
            "phone": "9822400001",
            "role": "student",
        },
    ).json()
    cand_hdrs = auth_headers(client, "link_cand@firstgear.com", "Password@123")

    # Candidate searchable before linking
    cands = client.get(
        "/api/v1/students/account-candidates",
        params={"q": "link_cand"},
        headers=rec_hdrs,
    )
    assert cands.status_code == 200, cands.text
    assert any(c["id"] == u_reg["id"] for c in cands.json())

    stu_a = client.post(
        "/api/v1/students/",
        json={"full_name": "Student A", "phone": "9822400011", "email": "link_cand@firstgear.com"},
        headers=rec_hdrs,
    ).json()
    stu_b = client.post(
        "/api/v1/students/",
        json={"full_name": "Student B", "phone": "9822400012"},
        headers=rec_hdrs,
    ).json()

    # Receptionist links student A
    lnk = client.post(
        f"/api/v1/students/{stu_a['id']}/account",
        json={"user_id": u_reg["id"]},
        headers=rec_hdrs,
    )
    assert lnk.status_code == 200, lnk.text

    # Duplicate linking same user to Student B must fail
    dup_lnk = client.post(
        f"/api/v1/students/{stu_b['id']}/account",
        json={"user_id": u_reg["id"]},
        headers=rec_hdrs,
    )
    assert dup_lnk.status_code in (400, 409), dup_lnk.text

    # Student self-edit works on /students/me, while restricted PATCH /{id} is denied
    me_patch = client.patch(
        "/api/v1/students/me",
        json={
            "pickup_address": "FC Road Gate 1",
            "requires_pickup": True,
            "preferred_instructor_gender": "female",
        },
        headers=cand_hdrs,
    )
    assert me_patch.status_code == 200, me_patch.text
    assert me_patch.json()["pickup_address"] == "FC Road Gate 1"
    assert me_patch.json()["requires_pickup"] is True

    forbidden_patch = client.patch(
        f"/api/v1/students/{stu_a['id']}",
        json={"licence_status": "dl_issued", "is_active": False},
        headers=cand_hdrs,
    )
    assert forbidden_patch.status_code == 403

    # Enrolment + e-sign enforcement
    courses = client.get("/api/v1/courses/", headers=admin_hdrs).json()
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": stu_a["id"], "course_id": courses[0]["id"]},
        headers=rec_hdrs,
    ).json()

    png_url = _make_png_data_url()
    # Staff cannot use student_portal channel
    staff_spoof = client.post(
        f"/api/v1/documents/enrollments/{enr['id']}/e-sign",
        json={
            "signer_name": "Student A",
            "accepted_terms": True,
            "terms_version": "FG-ENR-TERMS-v2026.1",
            "signature_channel": "student_portal",
            "signature_data_url": png_url,
        },
        headers=rec_hdrs,
    )
    assert staff_spoof.status_code == 403

    # Tiny/corrupt signature rejected
    tiny_sig = client.post(
        f"/api/v1/documents/enrollments/{enr['id']}/e-sign",
        json={
            "signer_name": "Student A",
            "accepted_terms": True,
            "terms_version": "FG-ENR-TERMS-v2026.1",
            "signature_channel": "in_person_kiosk",
            "signature_data_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
        },
        headers=rec_hdrs,
    )
    assert tiny_sig.status_code == 422

    # Valid kiosk signature with drawn PNG stores metadata cleanly
    valid_kiosk = client.post(
        f"/api/v1/documents/enrollments/{enr['id']}/e-sign",
        json={
            "signer_name": "Student A",
            "accepted_terms": True,
            "terms_version": "FG-ENR-TERMS-v2026.1",
            "signature_channel": "in_person_kiosk",
            "signature_data_url": png_url,
        },
        headers=rec_hdrs,
    )
    assert valid_kiosk.status_code == 201, valid_kiosk.text
    assert valid_kiosk.json()["signer_name"] == "Student A"
    assert valid_kiosk.json()["signature_channel"] == "in_person_kiosk"

    # Unlink & verify unlinked
    unlnk = client.delete(
        f"/api/v1/students/{stu_a['id']}/account", headers=rec_hdrs
    )
    assert unlnk.status_code == 200
    assert unlnk.json()["user_id"] is None


def test_car_licence_package_fee_split_and_csv_exports(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    stu = client.post(
        "/api/v1/students/",
        json={"full_name": "Split Student", "phone": "9822500001"},
        headers=rec_hdrs,
    ).json()
    courses = client.get("/api/v1/courses/", headers=admin_hdrs).json()
    car_lic = [c for c in courses if c["code"] == "CAR_LICENCE"][0]
    assert Decimal(car_lic["price"]) == Decimal("10500.00")
    assert Decimal(car_lic["included_govt_fee_amount"]) == Decimal("1000.00")

    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": stu["id"], "course_id": car_lic["id"]},
        headers=rec_hdrs,
    ).json()
    inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{enr['id']}",
        json={"tax_rate_percent": "18.00", "is_taxable": True},
        headers=rec_hdrs,
    ).json()
    # Inside 10500: 9500 school taxable (+1710 GST = 11210) + 1000 govt exempt = 12210.00
    assert Decimal(inv["subtotal_amount"]) == Decimal("9500.00")
    assert Decimal(inv["tax_amount"]) == Decimal("1710.00")
    assert Decimal(inv["govt_fee_amount"]) == Decimal("1000.00")
    assert Decimal(inv["total_amount"]) == Decimal("12210.00")

    # Invoice CSV & Analytics CSV
    inv_csv = client.get("/api/v1/finance/export/invoices.csv", headers=rec_hdrs)
    assert inv_csv.status_code == 200
    assert "text/csv" in inv_csv.headers["content-type"]
    assert inv["invoice_number"] in inv_csv.text

    rep_forbid = client.get("/api/v1/analytics/export", headers=rec_hdrs)
    assert rep_forbid.status_code == 403

    ana_csv = client.get("/api/v1/analytics/export", headers=admin_hdrs)
    assert ana_csv.status_code == 200
    assert "text/csv" in ana_csv.headers["content-type"]
    assert "billed_school_service_fees" in ana_csv.text
    assert "instructor_utilisation_percent" in ana_csv.text

    # Admin updating future included_govt_fee_amount leaves existing snapshot untouched
    upd = client.patch(
        f"/api/v1/courses/{car_lic['id']}",
        json={"included_govt_fee_amount": "1250.00"},
        headers=admin_hdrs,
    )
    assert upd.status_code == 200
    old_inv = client.get(f"/api/v1/finance/invoices/{inv['id']}", headers=rec_hdrs).json()
    assert Decimal(old_inv["govt_fee_amount"]) == Decimal("1000.00")


def test_granular_guardian_permissions_and_idor(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    client.post(
        "/api/v1/auth/register",
        json={
            "email": "p_prog@firstgear.com",
            "password": "Password@123",
            "full_name": "Progress Parent",
            "phone": "9822600001",
            "role": "parent",
        },
    )
    client.post(
        "/api/v1/auth/register",
        json={
            "email": "p_pay@firstgear.com",
            "password": "Password@123",
            "full_name": "Finance Parent",
            "phone": "9822600002",
            "role": "parent",
        },
    )
    p_prog_hdrs = auth_headers(client, "p_prog@firstgear.com", "Password@123")
    p_pay_hdrs = auth_headers(client, "p_pay@firstgear.com", "Password@123")

    s = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="ward_s1@firstgear.com", full_name="Ward One", phone="9822600011",
        pay_key="ward-p1",
    )
    other_s = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="ward_other@firstgear.com", full_name="Other Child", phone="9822600012",
        pay_key="ward-p2",
    )
    sid = s["student"]["id"]

    # Doc uploaded for ward
    client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(sid),
            "document_type": "identity_proof",
        },
        files={"file": ("id.png", b"\x89PNG\r\n\x1a\n" + b"0" * 120, "image/png")},
        headers=rec_hdrs,
    )

    # Parent 1: progress ONLY
    assert (
        client.post(
            f"/api/v1/students/{sid}/guardians",
            json={
                "full_name": "Progress Parent",
                "phone": "9822600001",
                "email": "p_prog@firstgear.com",
                "relationship_type": "mother",
                "can_view_progress": True,
                "can_view_bookings": False,
                "can_view_payments": False,
                "can_view_documents": False,
            },
            headers=rec_hdrs,
        ).status_code
        == 201
    )
    # Parent 2: payments + bookings + documents, NO progress
    assert (
        client.post(
            f"/api/v1/students/{sid}/guardians",
            json={
                "full_name": "Finance Parent",
                "phone": "9822600002",
                "email": "p_pay@firstgear.com",
                "relationship_type": "father",
                "can_view_progress": False,
                "can_view_bookings": True,
                "can_view_payments": True,
                "can_view_documents": True,
            },
            headers=rec_hdrs,
        ).status_code
        == 201
    )

    # Progress parent sees progress (200), sees NO invoices & NO documents
    assert client.get(f"/api/v1/lessons/students/{sid}/progress", headers=p_prog_hdrs).status_code == 200
    assert len(client.get("/api/v1/finance/invoices", params={"student_id": sid}, headers=p_prog_hdrs).json()["items"]) == 0
    assert len(client.get("/api/v1/documents/", params={"owner_type": "student", "owner_id": sid}, headers=p_prog_hdrs).json()) == 0
    # Other child blocked (404)
    assert client.get(f"/api/v1/students/{other_s['student']['id']}", headers=p_prog_hdrs).status_code == 404

    # Finance parent sees invoices (1) & documents (1), denied progress (403)
    assert len(client.get("/api/v1/finance/invoices", params={"student_id": sid}, headers=p_pay_hdrs).json()["items"]) == 1
    assert len(client.get("/api/v1/documents/", params={"owner_type": "student", "owner_id": sid}, headers=p_pay_hdrs).json()) == 1
    assert client.get(f"/api/v1/lessons/students/{sid}/progress", headers=p_pay_hdrs).status_code == 403


def test_rto_pass_course_offer_consent_and_question_bank_limits(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    avail = client.get("/api/v1/assessments/availability", headers=rec_hdrs)
    assert avail.status_code == 200
    assert avail.json()["total_active_questions"] >= 5

    s = _register_and_activate_student(
        client, admin_hdrs, rec_hdrs,
        email="offer_s@firstgear.com", full_name="Offer Learner", phone="9822700001",
        pay_key="offer-p1",
    )
    too_many = client.post(
        "/api/v1/assessments/attempts",
        json={"student_id": s["student"]["id"], "question_count": 50},
        headers=s["headers"],
    )
    # Schema rejects > 50 or service rejects > bank size (never silently caps)
    assert too_many.status_code in (400, 422)
    too_many_bank = client.post(
        "/api/v1/assessments/attempts",
        json={"student_id": s["student"]["id"], "question_count": 49},
        headers=s["headers"],
    )
    assert too_many_bank.status_code == 400

    # RTO workflow leading to RTO PASSED -> automatic CourseOffer
    lcase = client.post(
        "/api/v1/licensing/cases",
        json={"student_id": s["student"]["id"], "rto_office": "MH-12 Pune", "vehicle_class": "LMV"},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/learners-licence",
        json={"ll_number": "MH12-OFFER-LL1", "ll_issue_date": "2027-01-10"},
        headers=rec_hdrs,
    )
    t1 = client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/rto-tests",
        json={"test_date": "2027-02-20T10:00:00+05:30", "require_school_vehicle": False},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/licensing/rto-tests/{t1['id']}/result",
        json={"outcome": "passed"},
        headers=rec_hdrs,
    )

    offers = client.get(
        "/api/v1/courses/offers",
        params={"student_id": s["student"]["id"]},
        headers=s["headers"],
    ).json()
    assert len(offers) == 1
    offer = offers[0]
    assert offer["status"] == "offered"

    # Accept WITHOUT enrollment creation consent -> accepted, no enrolment created
    acc1 = client.post(
        f"/api/v1/courses/offers/{offer['id']}/respond",
        json={"accept": True, "create_enrollment_consent": False, "notes": "Interested next month"},
        headers=s["headers"],
    )
    assert acc1.status_code == 200
    assert acc1.json()["status"] == "accepted"
    assert acc1.json()["converted_enrollment_id"] is None

    # Now explicit consent enrolment via second offer
    courses = client.get("/api/v1/courses/", headers=admin_hdrs).json()
    two_w = [c for c in courses if c["code"] == "TWO_WHEELER"][0]
    o2 = client.post(
        "/api/v1/courses/offers",
        json={
            "student_id": s["student"]["id"],
            "recommended_course_id": two_w["id"],
            "offer_message": "Add scooter package?",
        },
        headers=rec_hdrs,
    )
    assert o2.status_code == 201, o2.text
    # Duplicate active offer prevented cleanly (409)
    dup_o2 = client.post(
        "/api/v1/courses/offers",
        json={
            "student_id": s["student"]["id"],
            "recommended_course_id": two_w["id"],
        },
        headers=rec_hdrs,
    )
    assert dup_o2.status_code == 409

    conv = client.post(
        f"/api/v1/courses/offers/{o2.json()['id']}/respond",
        json={"accept": True, "create_enrollment_consent": True},
        headers=s["headers"],
    )
    assert conv.status_code == 200, conv.text
    assert conv.json()["status"] == "converted"
    assert conv.json()["converted_enrollment_id"] is not None


def test_notification_providers_and_advisory_worker_cycle(client, TestSessionLocal, monkeypatch):
    # Unconfigured external providers must return (False, reason) rather than faking sent status
    monkeypatch.setattr(settings, "SMTP_HOST", None)
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", None)
    monkeypatch.setattr(settings, "WEBHOOK_NOTIFICATION_URL", None)

    email_item = NotificationOutbox(
        event_type="test",
        channel=NotificationChannel.EMAIL,
        recipient_address="learner@firstgear.com",
        subject="Test",
        body="Body",
    )
    ok_smtp, err_smtp = SmtpEmailProvider().deliver(email_item)
    assert ok_smtp is False
    assert err_smtp and "SMTP_HOST" in err_smtp

    sms_item = NotificationOutbox(
        event_type="test",
        channel=NotificationChannel.SMS,
        recipient_address="9999999999",
        body="Body",
    )
    ok_tw, err_tw = TwilioNotificationProvider().deliver(sms_item)
    assert ok_tw is False
    assert err_tw and "Twilio" in err_tw

    ok_wh, err_wh = WebhookNotificationProvider().deliver(sms_item)
    assert ok_wh is False
    assert err_wh and "WEBHOOK_NOTIFICATION_URL" in err_wh

    # Mocked configured Twilio dispatch via MultiChannelProvider succeeds cleanly
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", "AC_TEST_SID")
    monkeypatch.setattr(settings, "TWILIO_AUTH_TOKEN", "test_token")
    monkeypatch.setattr(settings, "TWILIO_SMS_FROM", "+15005550006")

    class _FakeResp:
        status_code = 201
        text = "{}"

    monkeypatch.setattr("app.modules.notifications.providers.httpx.post", lambda *a, **kw: _FakeResp())
    ok_multi, err_multi = MultiChannelProvider().deliver(sms_item)
    assert ok_multi is True
    assert err_multi is None

    monkeypatch.setattr(notification_worker, "SessionLocal", TestSessionLocal)
    db = TestSessionLocal()
    try:
        item = enqueue_notification(
            db,
            event_type="worker_test",
            channel=NotificationChannel.IN_APP,
            recipient_address="student@firstgear.com",
            subject="Reminder",
            body="Lesson tomorrow at 07:00 IST",
            idempotency_key="worker-cycle-test-1",
        )
        db.commit()
        nid = item.id
    finally:
        db.close()

    res = notification_worker.run_worker_cycle()
    assert res["acquired_lock"] is True
    assert res["delivery"]["sent"] >= 1

    db2 = TestSessionLocal()
    try:
        refreshed = db2.get(NotificationOutbox, nid)
        assert refreshed is not None
        assert refreshed.status == NotificationStatus.SENT
        assert refreshed.provider_name == "logging_dev"
    finally:
        db2.close()
