import argparse
import base64
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal
import struct
from uuid import uuid4
import zlib

from fastapi.testclient import TestClient
from sqlalchemy import func, select, text

from app.cli.seed_data import seed_reference_and_demo_data
from app.core.config import settings
from app.core.rate_limit import login_rate_limiter
from app.core.security import hash_password
from app.core.timezone import business_today, ensure_utc
from app.db.session import SessionLocal
from app.main import app
from app.modules.admissions.models import EnquirySource, Lead, LeadStatus, VehicleInterest
from app.modules.courses.models import (
    Course,
    CourseComponent,
    CoursePricingModel,
    CreditEntryReason,
    CreditLedgerEntry,
    Enrollment,
    EnrollmentComponent,
    EnrollmentStatus,
)
from app.modules.finance.models import (
    Invoice,
    InvoiceLineItem,
    InvoiceStatus,
    Payment,
    PaymentMethod,
    PaymentStatus,
    RevenueCategory,
)
from app.modules.identity.models import User, UserRole
from app.modules.scheduling.models import Classroom
from app.modules.students.models import (
    GenderPreference,
    Student,
    StudentLicenceStatus,
)


def _demo_signature_data_url() -> str:
    """Create a real deterministic non-empty PNG canvas data URL for demo seeding."""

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


def _reset_operational_demo_tables() -> None:
    """Explicit dev-only reset before re-seeding demo operational tables."""
    db = SessionLocal()
    try:
        tables = [
            "audit_logs",
            "notification_outbox",
            "payroll_lesson_items",
            "instructor_payrolls",
            "vehicle_expenses",
            "traffic_fines",
            "vehicle_fuel_logs",
            "vehicle_maintenance_records",
            "vehicle_availability_blocks",
            "payments",
            "refunds",
            "invoice_line_items",
            "invoices",
            "skill_progress_records",
            "lesson_evaluations",
            "course_reviews",
            "rto_test_attempts",
            "licence_cases",
            "practice_test_answers",
            "practice_test_attempts",
            "lesson_booking_events",
            "lesson_bookings",
            "documents",
            "credit_ledger",
            "extra_lesson_purchases",
            "course_offers",
            "enrollment_components",
            "enrollments",
            "student_guardians",
            "guardians",
            "students",
            "lead_follow_ups",
            "leads",
        ]
        db.execute(
            text(f"TRUNCATE TABLE {', '.join(tables)} RESTART IDENTITY CASCADE")
        )
        db.commit()
    finally:
        db.close()


def _ensure_user(
    db,
    *,
    email: str,
    password: str,
    full_name: str,
    phone: str,
    role: UserRole,
    update_empty_name_and_pw: bool = False,
) -> User:
    u = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if not u:
        u = User(
            email=email.lower(),
            password_hash=hash_password(password),
            full_name=full_name,
            phone=phone,
            role=role,
            is_active=True,
        )
        db.add(u)
        db.commit()
        db.refresh(u)
    elif update_empty_name_and_pw and not u.full_name:
        u.full_name = full_name
        u.phone = u.phone or phone
        u.password_hash = hash_password(password)
        u.is_active = True
        db.commit()
        db.refresh(u)
    return u


def _ist_iso(d: date, hh: int, mm: int = 0) -> str:
    return f"{d.isoformat()}T{hh:02d}:{mm:02d}:00+05:30"


def seed_demo_operations() -> None:
    prev_demo_isolation = settings.DEMO_ISOLATION_ENABLED
    settings.DEMO_ISOLATION_ENABLED = False
    try:
        _seed_demo_operations_impl()
    finally:
        settings.DEMO_ISOLATION_ENABLED = prev_demo_isolation


def _seed_demo_operations_impl() -> None:
    seed_reference_and_demo_data(include_demo_fleet_and_staff=True)
    login_rate_limiter.reset()

    db = SessionLocal()
    try:
        _ensure_user(
            db,
            email="admin@firstgear.com",
            password="AdminPass@12345",
            full_name="Vikram Gokhale",
            phone="9822000001",
            role=UserRole.ADMIN,
            update_empty_name_and_pw=True,
        )
        student_user = _ensure_user(
            db,
            email="student@firstgear.com",
            password="Student@12345",
            full_name="Aarav Kulkarni",
            phone="9822400001",
            role=UserRole.STUDENT,
        )
        student2_user = _ensure_user(
            db,
            email="neha.joshi@firstgear.com",
            password="Student@12345",
            full_name="Neha Joshi",
            phone="9822400002",
            role=UserRole.STUDENT,
        )
        parent_user = _ensure_user(
            db,
            email="parent@firstgear.com",
            password="Parent@12345",
            full_name="Sanjay Kulkarni",
            phone="9822400099",
            role=UserRole.PARENT,
        )
        parent2_user = _ensure_user(
            db,
            email="meenal.deshpande@firstgear.com",
            password="Parent@12345",
            full_name="Meenal Deshpande",
            phone="9822400088",
            role=UserRole.PARENT,
        )

        student_user_id = student_user.id
        student2_user_id = student2_user.id
        parent_user_id = parent_user.id
        parent2_user_id = parent2_user.id

        existing_students = int(db.scalar(select(func.count(Student.id))) or 0)
        existing_leads = int(db.scalar(select(func.count(Lead.id))) or 0)
        if existing_students > 0 or existing_leads > 0:
            print(
                f"Demo operational data already present ({existing_leads} leads, {existing_students} students). Skipping duplicate seed."
            )
            return
    finally:
        db.close()

    today = business_today()

    with TestClient(app) as client:
        def login_headers(email: str, password: str) -> dict[str, str]:
            r = client.post(
                "/api/v1/auth/login",
                json={"email": email, "password": password},
            )
            assert r.status_code == 200, f"Login failed for {email}: {r.text}"
            return {"Authorization": f"Bearer {r.json()['access_token']}"}

        admin_hdrs = login_headers("admin@firstgear.com", "AdminPass@12345")
        rec_hdrs = login_headers("reception@firstgear.com", "Reception@12345")
        stu_hdrs = login_headers("student@firstgear.com", "Student@12345")
        anita_hdrs = login_headers("anita.sharma@firstgear.com", "Instructor@12345")
        rajesh_hdrs = login_headers("rajesh.kulkarni@firstgear.com", "Instructor@12345")
        priya_hdrs = login_headers("priya.deshmukh@firstgear.com", "Instructor@12345")

        courses = {c["code"]: c for c in client.get("/api/v1/courses/", headers=rec_hdrs).json()}
        instructors = {
            i["employee_code"]: i
            for i in client.get("/api/v1/instructors/?page_size=20", headers=rec_hdrs).json()["items"]
        }
        vehicles = {
            v["registration_number"]: v
            for v in client.get("/api/v1/fleet/vehicles?page_size=20", headers=rec_hdrs).json()["items"]
        }
        skills = client.get("/api/v1/lessons/skills", headers=rec_hdrs).json()

        anita = instructors["FG-INS-001"]
        rajesh = instructors["FG-INS-002"]
        priya = instructors["FG-INS-003"]
        car1 = vehicles["MH12FG1001"]
        car2 = vehicles["MH12FG1002"]
        scooter1 = vehicles["MH12FG2001"]
        sim1 = vehicles["MH12SIM001"]

        # 1. Create Enquiries (6 realistic Pune prospects)
        leads_payloads = [
            {
                "full_name": "Aarav Kulkarni",
                "phone": "9822400001",
                "email": "student@firstgear.com",
                "date_of_birth": "2002-05-14",
                "source": "phone",
                "vehicle_interest": "car",
                "interested_course_id": courses["CAR_LEARNER"]["id"],
                "has_learner_license": True,
                "requested_trial": True,
                "pickup_address": "Kothrud, Near Karve Statue, Pune",
                "preferred_schedule": "Morning 7 AM or Evening 5 PM",
            },
            {
                "full_name": "Neha Joshi",
                "phone": "9822400002",
                "email": "neha.joshi@firstgear.com",
                "date_of_birth": "2000-11-22",
                "source": "walk_in",
                "vehicle_interest": "car",
                "interested_course_id": courses["CAR_LICENCE"]["id"],
                "has_learner_license": True,
                "requested_trial": False,
                "pickup_address": "Baner Road, Balewadi High Street, Pune",
                "preferred_schedule": "Morning 9 AM",
            },
            {
                "full_name": "Rohan Deshpande",
                "phone": "9822400003",
                "email": "rohan.deshpande@firstgear.com",
                "date_of_birth": "2004-02-08",
                "source": "whatsapp",
                "vehicle_interest": "two_wheeler",
                "interested_course_id": courses["TWO_WHEELER"]["id"],
                "has_learner_license": False,
                "requested_trial": False,
                "pickup_address": "Viman Nagar, Pune",
                "preferred_schedule": "Evening 6 PM",
            },
            {
                "full_name": "Karan Mehta",
                "phone": "9822400004",
                "email": "karan.mehta@firstgear.com",
                "date_of_birth": "1998-07-19",
                "source": "phone",
                "vehicle_interest": "car",
                "interested_course_id": courses["REFRESHER"]["id"],
                "has_learner_license": True,
                "requested_trial": False,
                "pickup_address": "Aundh, Pune",
                "preferred_schedule": "Afternoon",
            },
            {
                "full_name": "Snehal Pawar",
                "phone": "9822400005",
                "email": "snehal.pawar@firstgear.com",
                "date_of_birth": "2003-03-27",
                "source": "whatsapp",
                "vehicle_interest": "car",
                "interested_course_id": courses["CAR_LEARNER"]["id"],
                "has_learner_license": False,
                "requested_trial": True,
                "pickup_address": "Wakad, Pune",
                "preferred_schedule": "Morning 9 AM (Female instructor)",
            },
            {
                "full_name": "Divya Nair",
                "phone": "9822400006",
                "email": "divya.nair@firstgear.com",
                "date_of_birth": "2001-12-03",
                "source": "whatsapp",
                "vehicle_interest": "two_wheeler",
                "interested_course_id": courses["TWO_WHEELER"]["id"],
                "has_learner_license": False,
                "requested_trial": False,
                "pickup_address": "Koregaon Park, Pune",
                "preferred_schedule": "Evening 5 PM",
            },
        ]

        created_leads = []
        for payload in leads_payloads:
            r = client.post("/api/v1/enquiries/", json=payload, headers=rec_hdrs)
            assert r.status_code == 201, r.text
            created_leads.append(r.json())

        # Follow-up on Divya (#6) and schedule trial for Snehal (#5)
        client.post(
            f"/api/v1/enquiries/{created_leads[5]['id']}/follow-ups",
            json={
                "channel": "whatsapp",
                "notes": "Sent Two-Wheeler package brochure and 6 PM evening batch slots.",
                "next_follow_up_at": _ist_iso(today + timedelta(days=1), 11),
            },
            headers=rec_hdrs,
        )
        trial_snehal = client.post(
            f"/api/v1/enquiries/{created_leads[4]['id']}/trial-lesson",
            json={
                "start_time": _ist_iso(today + timedelta(days=1), 9),
                "duration_minutes": 30,
                "preferred_instructor_gender": "female",
            },
            headers=rec_hdrs,
        )
        assert trial_snehal.status_code == 201, trial_snehal.text

        # Trial + pass + convert for Aarav (#1)
        t_aarav = client.post(
            f"/api/v1/enquiries/{created_leads[0]['id']}/trial-lesson",
            json={
                "start_time": _ist_iso(today - timedelta(days=4), 8),
                "duration_minutes": 30,
                "preferred_instructor_gender": "any",
            },
            headers=rec_hdrs,
        )
        assert t_aarav.status_code == 201, t_aarav.text
        client.post(
            f"/api/v1/enquiries/{created_leads[0]['id']}/trial-result",
            json={
                "result": "passed",
                "notes": "Good coordination; recommended Car Learner package.",
                "booking_id": t_aarav.json()["id"],
            },
            headers=rec_hdrs,
        )

        # Convert first 4 leads into students
        aarav = client.post(
            f"/api/v1/enquiries/{created_leads[0]['id']}/convert",
            json={
                "address": "Flat 402, Karve Road, Kothrud, Pune",
                "requires_pickup": True,
                "preferred_instructor_gender": "any",
            },
            headers=rec_hdrs,
        ).json()
        neha = client.post(
            f"/api/v1/enquiries/{created_leads[1]['id']}/convert",
            json={
                "address": "Baner High Street, Pune",
                "requires_pickup": True,
                "preferred_instructor_gender": "female",
            },
            headers=rec_hdrs,
        ).json()
        rohan = client.post(
            f"/api/v1/enquiries/{created_leads[2]['id']}/convert",
            json={
                "address": "Viman Nagar, Pune",
                "requires_pickup": False,
                "preferred_instructor_gender": "any",
            },
            headers=rec_hdrs,
        ).json()
        karan = client.post(
            f"/api/v1/enquiries/{created_leads[3]['id']}/convert",
            json={
                "address": "Aundh, Pune",
                "requires_pickup": False,
                "preferred_instructor_gender": "male",
            },
            headers=rec_hdrs,
        ).json()

        # Link Aarav & Neha student accounts + Parents with granular permissions
        client.post(
            f"/api/v1/students/{aarav['id']}/account",
            json={"user_id": student_user_id},
            headers=rec_hdrs,
        )
        client.post(
            f"/api/v1/students/{neha['id']}/account",
            json={"user_id": student2_user_id},
            headers=rec_hdrs,
        )
        client.post(
            f"/api/v1/students/{aarav['id']}/guardians",
            json={
                "full_name": "Sanjay Kulkarni",
                "phone": "9822400099",
                "email": "parent@firstgear.com",
                "relationship_type": "father",
                "parent_user_id": parent_user_id,
                "is_primary": True,
                "can_view_progress": True,
                "can_receive_notifications": True,
                "can_view_payments": True,
                "can_view_bookings": True,
                "can_view_documents": True,
            },
            headers=rec_hdrs,
        )
        client.post(
            f"/api/v1/students/{rohan['id']}/guardians",
            json={
                "full_name": "Meenal Deshpande",
                "phone": "9822400088",
                "email": "meenal.deshpande@firstgear.com",
                "relationship_type": "mother",
                "parent_user_id": parent2_user_id,
                "is_primary": True,
                "can_view_progress": True,
                "can_receive_notifications": True,
                "can_view_payments": False,
                "can_view_bookings": True,
                "can_view_documents": False,
            },
            headers=rec_hdrs,
        )

        # Upload & verify Aadhaar document for Aarav + Pending document for Neha
        doc_aarav = client.post(
            "/api/v1/documents/upload",
            data={
                "owner_type": "student",
                "owner_id": str(aarav["id"]),
                "document_type": "identity_proof",
                "notes": "Verified Aadhaar KYC at front desk",
            },
            files={"file": ("aarav_aadhaar.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF", "application/pdf")},
            headers=rec_hdrs,
        ).json()
        client.patch(
            f"/api/v1/documents/{doc_aarav['id']}/verify",
            json={"status": "verified"},
            headers=rec_hdrs,
        )
        client.post(
            "/api/v1/documents/upload",
            data={
                "owner_type": "student",
                "owner_id": str(neha["id"]),
                "document_type": "learners_licence",
                "notes": "Pending staff review",
            },
            files={"file": ("neha_ll_scan.png", b"\x89PNG\r\n\x1a\nIHDR", "image/png")},
            headers=rec_hdrs,
        )

        # 2. Enrolments, E-Sign, GST Invoices & Payments
        # Aarav: Car Learner (₹7,500 + 18% GST = ₹8,850 + ₹1,000 Govt RTO Fee = ₹9,850) -> Partial ₹5,000 UPI -> Active
        enr_aarav = client.post(
            "/api/v1/enrollments/",
            json={"student_id": aarav["id"], "course_id": courses["CAR_LEARNER"]["id"]},
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/documents/enrollments/{enr_aarav['id']}/e-sign",
            json={
                "signer_name": "Aarav Kulkarni",
                "accepted_terms": True,
                "terms_version": "FG-ENR-TERMS-v2026.1",
                "signature_channel": "student_portal",
                "signature_data_url": _demo_signature_data_url(),
            },
            headers=stu_hdrs,
        )
        inv_aarav = client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr_aarav['id']}",
            json={
                "is_taxable": True,
                "tax_rate_percent": "18.00",
                "govt_rto_fee_amount": "1000.00",
                "govt_rto_fee_description": "MH12 Pune LL/DL Statutory Govt Fee",
            },
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/finance/invoices/{inv_aarav['id']}/payments",
            json={
                "amount": "5000.00",
                "payment_method": "upi",
                "reference_number": "UPI-FG-88412",
                "idempotency_key": "demo-aarav-part1",
            },
            headers=rec_hdrs,
        )

        # Neha: Car + Licence (₹10,500 + 18% GST = ₹12,390) -> Paid Full (Card) -> Active
        enr_neha = client.post(
            "/api/v1/enrollments/",
            json={"student_id": neha["id"], "course_id": courses["CAR_LICENCE"]["id"]},
            headers=rec_hdrs,
        ).json()
        inv_neha = client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr_neha['id']}",
            json={"is_taxable": True, "tax_rate_percent": "18.00"},
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/finance/invoices/{inv_neha['id']}/payments",
            json={
                "amount": inv_neha["total_amount"],
                "payment_method": "card",
                "reference_number": "POS-44109",
                "idempotency_key": "demo-neha-full",
            },
            headers=rec_hdrs,
        )

        # Rohan: Two-Wheeler (₹3,500 + 18% GST = ₹4,130) -> Paid Full (Cash) -> Active
        enr_rohan = client.post(
            "/api/v1/enrollments/",
            json={"student_id": rohan["id"], "course_id": courses["TWO_WHEELER"]["id"]},
            headers=rec_hdrs,
        ).json()
        inv_rohan = client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr_rohan['id']}",
            json={"is_taxable": True, "tax_rate_percent": "18.00"},
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/finance/invoices/{inv_rohan['id']}/payments",
            json={
                "amount": inv_rohan["total_amount"],
                "payment_method": "cash",
                "reference_number": "RCPT-CASH-101",
                "idempotency_key": "demo-rohan-full",
            },
            headers=rec_hdrs,
        )

        # Karan: Refresher (2 lessons = ₹1,400 + GST) -> Pending Payment (visible as open receivable)
        enr_karan = client.post(
            "/api/v1/enrollments/",
            json={"student_id": karan["id"], "course_id": courses["REFRESHER"]["id"], "quantity": 2},
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr_karan['id']}",
            json={"is_taxable": True, "tax_rate_percent": "18.00"},
            headers=rec_hdrs,
        )

        # 3. Completed Historical Lessons + Evaluations (for Progress, Payroll, Utilisation, and Chart)
        past_slots = [
            (enr_aarav["id"], aarav["id"], anita["id"], car1["id"], anita_hdrs, today - timedelta(days=3), 7, 4, "Good steering control on straight stretches.", "Clutch bite timing on slope", "Hill start clutch control"),
            (enr_neha["id"], neha["id"], anita["id"], car2["id"], anita_hdrs, today - timedelta(days=2), 9, 5, "Confident mirror checks and clean gear downshifts.", None, "Reverse bay parking"),
            (enr_rohan["id"], rohan["id"], rajesh["id"], scooter1["id"], rajesh_hdrs, today - timedelta(days=1), 11, 4, "Balanced slow-speed weaving and figure-8 drills.", "Left turn indicator timing", "Roundabout signalling"),
            (enr_aarav["id"], aarav["id"], anita["id"], car1["id"], anita_hdrs, today, 7, 4, "Steady improvement in 2nd to 3rd gear transitions in traffic.", "Tight U-turn positioning", "Parallel parking"),
        ]
        for eid, _sid, iid, vid, ihdrs, d, hh, rating, notes, weak, nxt in past_slots:
            b_resp = client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": eid,
                    "start_time": _ist_iso(d, hh),
                    "instructor_id": iid,
                    "vehicle_id": vid,
                },
                headers=rec_hdrs,
            )
            assert b_resp.status_code == 201, b_resp.text
            b_id = b_resp.json()["id"]
            ev_resp = client.post(
                f"/api/v1/lessons/bookings/{b_id}/complete",
                json={
                    "overall_rating": rating,
                    "summary_notes": notes,
                    "weak_areas": weak,
                    "recommended_next_practice": nxt,
                    "skills_practised": [
                        {"skill_id": skills[0]["id"], "rating": rating, "weak_area_flagged": False},
                        {"skill_id": skills[4]["id"], "rating": max(2, rating - 1), "weak_area_flagged": rating < 5},
                    ],
                },
                headers=ihdrs,
            )
            assert ev_resp.status_code == 200, ev_resp.text

        # Today's scheduled lessons across Anita, Rajesh, Priya (for Schedule Matrix + Upcoming)
        today_schedule = [
            (enr_neha["id"], anita["id"], car2["id"], today, 10, 0),
            (enr_rohan["id"], rajesh["id"], scooter1["id"], today, 11, 30),
            (enr_aarav["id"], priya["id"], car1["id"], today, 15, 0),
            (enr_neha["id"], priya["id"], car2["id"], today, 16, 30),
            (enr_rohan["id"], priya["id"], scooter1["id"], today, 18, 0),
            (enr_aarav["id"], anita["id"], car1["id"], today + timedelta(days=1), 7, 30),
        ]
        # Also book 1 Simulator session for Aarav tomorrow morning with Anita
        aarav_credits = client.get(f"/api/v1/enrollments/{enr_aarav['id']}/credits", headers=rec_hdrs).json()
        sim_comp = next((c for c in aarav_credits if c["component_type"] == "simulator_session"), None)

        for eid, iid, vid, d, hh, mm in today_schedule:
            r = client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": eid,
                    "start_time": _ist_iso(d, hh, mm),
                    "instructor_id": iid,
                    "vehicle_id": vid,
                    "pickup_required": True,
                },
                headers=rec_hdrs,
            )
            assert r.status_code == 201, r.text

        if sim_comp:
            client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_aarav["id"],
                    "enrollment_component_id": sim_comp["component_id"],
                    "start_time": _ist_iso(today + timedelta(days=1), 11, 0),
                    "instructor_id": anita["id"],
                    "vehicle_id": sim1["id"],
                },
                headers=rec_hdrs,
            )

        # Book Classroom Theory session for Aarav & Road Signs session for Rohan (zero vehicles attached)
        classrooms = client.get("/api/v1/scheduling/classrooms", headers=rec_hdrs).json()
        theory_comp = next((c for c in aarav_credits if c["component_type"] == "theory_access"), None)
        rohan_credits = client.get(f"/api/v1/enrollments/{enr_rohan['id']}/credits", headers=rec_hdrs).json()
        signs_comp = next((c for c in rohan_credits if c["component_type"] == "road_signs_class"), None)
        if classrooms and theory_comp:
            r_theory = client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_aarav["id"],
                    "enrollment_component_id": theory_comp["component_id"],
                    "start_time": _ist_iso(today + timedelta(days=1), 12, 0),
                    "instructor_id": anita["id"],
                    "classroom_id": classrooms[0]["id"],
                },
                headers=rec_hdrs,
            )
            assert r_theory.status_code == 201, r_theory.text
        if classrooms and signs_comp:
            r_signs = client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_rohan["id"],
                    "enrollment_component_id": signs_comp["component_id"],
                    "start_time": _ist_iso(today + timedelta(days=1), 10, 0),
                    "instructor_id": anita["id"],
                    "classroom_id": classrooms[0]["id"],
                },
                headers=rec_hdrs,
            )
            assert r_signs.status_code == 201, r_signs.text

        # 4. Practice Theory Test Attempt for Aarav (100% score)
        att = client.post(
            "/api/v1/assessments/attempts",
            json={"question_count": 5, "pass_percentage": "70.00"},
            headers=stu_hdrs,
        ).json()
        bank_qs = {
            q["id"]: q["correct_option"]
            for q in client.get("/api/v1/assessments/questions", headers=admin_hdrs).json()
        }
        client.post(
            f"/api/v1/assessments/attempts/{att['attempt_id']}/submit",
            json={
                "answers": [
                    {"question_id": q["id"], "selected_option": bank_qs[q["id"]]}
                    for q in att["questions"]
                ]
            },
            headers=stu_hdrs,
        )

        # 5. Licence & RTO Cases (Neha DL eligible + RTO scheduled, Aarav LL expiring alert)
        lc_neha = client.post(
            "/api/v1/licensing/cases",
            json={
                "student_id": neha["id"],
                "enrollment_id": enr_neha["id"],
                "rto_office": "MH12 Pune RTO (Sangamwadi)",
                "vehicle_class": "LMV",
                "documents_submitted": True,
                "ll_application_number": "MH12-LL-APP-901",
            },
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/licensing/cases/{lc_neha['id']}/learners-licence",
            json={
                "ll_number": "MH1220260044112",
                "ll_issue_date": (today - timedelta(days=36)).isoformat(),
                "documents_submitted": True,
            },
            headers=rec_hdrs,
        )
        client.post(
            f"/api/v1/licensing/cases/{lc_neha['id']}/rto-tests",
            json={
                "test_date": _ist_iso(today + timedelta(days=5), 10),
                "duration_minutes": 120,
                "require_school_vehicle": True,
            },
            headers=rec_hdrs,
        )

        lc_aarav = client.post(
            "/api/v1/licensing/cases",
            json={
                "student_id": aarav["id"],
                "enrollment_id": enr_aarav["id"],
                "rto_office": "MH12 Pune RTO (Sangamwadi)",
                "vehicle_class": "LMV",
                "documents_submitted": True,
                "ll_application_number": "MH12-LL-APP-884",
            },
            headers=rec_hdrs,
        ).json()
        # LL issued ~5.5 months ago -> expiring in ~15 days (populates Alerts!)
        client.post(
            f"/api/v1/licensing/cases/{lc_aarav['id']}/learners-licence",
            json={
                "ll_number": "MH1220260011904",
                "ll_issue_date": (today - timedelta(days=165)).isoformat(),
                "documents_submitted": True,
            },
            headers=rec_hdrs,
        )

        # 6. Fleet Fuel Log, Scheduled Maintenance, Vehicle Expense & Insurance/Service Alert
        client.post(
            f"/api/v1/fleet/vehicles/{car1['id']}/fuel",
            json={
                "logged_at": _ist_iso(today - timedelta(days=1), 8),
                "litres": "24.50",
                "cost": "2580.00",
                "odometer_km": 24820,
                "fuel_station": "IndianOil Kothrud",
            },
            headers=rec_hdrs,
        )
        if "MH12FG1011" in vehicles:
            client.post(
                f"/api/v1/fleet/vehicles/{vehicles['MH12FG1011']['id']}/maintenance",
                json={
                    "maintenance_type": "routine_service",
                    "description": "Scheduled 30,000 km periodic service & dual-control pedal calibration",
                    "odometer_km": 29950,
                    "estimated_cost": "4200.00",
                    "vendor_name": "Pune Auto Care",
                    "scheduled_start_at": _ist_iso(today + timedelta(days=2), 9, 0),
                    "scheduled_end_at": _ist_iso(today + timedelta(days=2), 14, 0),
                    "mark_vehicle_in_maintenance": False,
                },
                headers=admin_hdrs,
            )
        client.post(
            f"/api/v1/fleet/vehicles/{car2['id']}/expenses",
            json={
                "category": "servicing",
                "amount": "3450.00",
                "incurred_on": (today - timedelta(days=2)).isoformat(),
                "description": "40,000 km brake pad inspection & CNG tune-up",
                "vendor_name": "Pune Auto Care",
            },
            headers=admin_hdrs,
        )
        client.patch(
            f"/api/v1/fleet/vehicles/{car2['id']}",
            json={"insurance_expiry": (today + timedelta(days=14)).isoformat()},
            headers=admin_hdrs,
        )

        # 6b. Completed LL + Passed RTO Test -> generates structured Next Course Offer for Rohan
        lc_rohan = client.post(
            "/api/v1/licensing/cases",
            json={
                "student_id": rohan["id"],
                "enrollment_id": enr_rohan["id"],
                "rto_office": "MH12 Pune RTO (Sangamwadi)",
                "vehicle_class": "MCWG",
                "documents_submitted": True,
                "ll_application_number": "MH12-MCWG-APP-702",
            },
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/licensing/cases/{lc_rohan['id']}/learners-licence",
            json={
                "ll_number": "MH1220260033811",
                "ll_issue_date": (today - timedelta(days=45)).isoformat(),
                "documents_submitted": True,
            },
            headers=rec_hdrs,
        )
        t_rohan = client.post(
            f"/api/v1/licensing/cases/{lc_rohan['id']}/rto-tests",
            json={
                "test_date": _ist_iso(today - timedelta(days=1), 10),
                "duration_minutes": 60,
                "require_school_vehicle": False,
            },
            headers=rec_hdrs,
        )
        if t_rohan.status_code == 201:
            att_id = t_rohan.json()["id"]
            client.post(
                f"/api/v1/licensing/rto-tests/{att_id}/result",
                json={"outcome": "passed"},
                headers=rec_hdrs,
            )
            client.post(
                f"/api/v1/licensing/cases/{lc_rohan['id']}/final-licence",
                json={
                    "dl_number": "MH1220269988112",
                    "dl_issue_date": today.isoformat(),
                    "dl_expiry_date": (today + timedelta(days=3650)).isoformat(),
                },
                headers=rec_hdrs,
            )

        # 7. Seed realistic Pune monthly volume (24 enquiries & 18 learners across recent days)
        _seed_monthly_school_scale(today=today, rec_user_email="reception@firstgear.com")

        # 8. Process Outbox Reminders so sent activity shows in UI
        client.post("/api/v1/notifications/scan-reminders", headers=rec_hdrs)
        client.post("/api/v1/notifications/process-due", headers=rec_hdrs)

    print("Rich operational demo data seeded successfully across all modules!")


def _seed_monthly_school_scale(*, today: date, rec_user_email: str) -> None:
    """Populate realistic Pune monthly cohort volume (enquiries, learners, enrolments, invoices) idempotently."""
    db = SessionLocal()
    try:
        rec_user = db.scalar(
            select(User).where(func.lower(User.email) == rec_user_email.lower())
        )
        actor_id = rec_user.id if rec_user else 1
        courses = {c.code: c for c in db.scalars(select(Course)).all()}
        comps_by_course: dict[int, list[CourseComponent]] = defaultdict(list)
        for comp in db.scalars(
            select(CourseComponent).order_by(CourseComponent.id.asc())
        ).all():
            comps_by_course[comp.course_id].append(comp)
        course_cycle = [
            courses["CAR_LEARNER"],
            courses["CAR_LICENCE"],
            courses["TWO_WHEELER"],
            courses["REFRESHER"],
        ]

        cohort_names = [
            ("Siddharth Kulkarni", "phone", "Kothrud"),
            ("Pooja Deshmukh", "whatsapp", "Baner"),
            ("Omkar Patwardhan", "walk_in", "Karve Nagar"),
            ("Tanvi Joshi", "whatsapp", "Aundh"),
            ("Pranav Gokhale", "phone", "Shivajinagar"),
            ("Aishwarya Bhosale", "walk_in", "Wakad"),
            ("Mayur Sawant", "whatsapp", "Viman Nagar"),
            ("Nidhi Ranade", "phone", "Bavdhan"),
            ("Harshad Kale", "walk_in", "Pashan"),
            ("Shraddha Pawar", "whatsapp", "Hadapsar"),
            ("Rutuja More", "phone", "Hinjewadi"),
            ("Akash Deshpande", "whatsapp", "Koregaon Park"),
            ("Smita Phadke", "walk_in", "Erandwane"),
            ("Tejas Chavan", "phone", "Deccan Gymkhana"),
            ("Pallavi Limaye", "whatsapp", "Camp"),
            ("Abhishek Shinde", "walk_in", "Kalyani Nagar"),
            ("Komal Jadhav", "phone", "Kondhwa"),
            ("Nikhil Oak", "whatsapp", "Warje"),
            ("Gauri Apte", "walk_in", "Bhosari"),
            ("Saurabh Mane", "phone", "Swargate"),
            ("Anjali Bhave", "whatsapp", "Bibvewadi"),
            ("Varun Sathe", "walk_in", "Sinhagad Road"),
            ("Megha Karmarkar", "phone", "Pimple Saudagar"),
            ("Yashwant Barve", "whatsapp", "Pimple Nilakh"),
        ]

        for idx, (full_name, src_str, area) in enumerate(cohort_names):
            phone = f"983300{1000 + idx}"
            email = f"learner.{idx + 1}@demo.firstgear.in"
            days_ago = (idx * 2) % 27 + 1
            created_ts = ensure_utc(
                datetime.combine(
                    today - timedelta(days=days_ago),
                    time(10, 0),
                    tzinfo=settings.business_tz,
                ),
                "created_ts",
            )
            course = course_cycle[idx % len(course_cycle)]
            will_convert = idx < 18

            lead = Lead(
                full_name=full_name,
                phone=phone,
                email=email,
                date_of_birth=date(1996 + (idx % 10), ((idx % 12) + 1), ((idx % 25) + 1)),
                source=EnquirySource(src_str),
                vehicle_interest=(
                    VehicleInterest.TWO_WHEELER
                    if course.code == "TWO_WHEELER"
                    else VehicleInterest.CAR
                ),
                interested_course_id=course.id,
                has_learner_license=(idx % 2 == 0),
                requested_trial=(idx % 3 == 0),
                pickup_address=f"{area}, Pune",
                preferred_schedule="Morning 7-10 AM" if idx % 2 == 0 else "Evening 4-7 PM",
                status=LeadStatus.CONVERTED if will_convert else LeadStatus.CONTACTED,
                assigned_staff_id=actor_id,
                created_by_id=actor_id,
                created_at=created_ts,
                converted_at=created_ts + timedelta(hours=4) if will_convert else None,
            )
            db.add(lead)
            db.flush()

            if not will_convert:
                continue

            stu = Student(
                lead_id=lead.id,
                full_name=full_name,
                phone=phone,
                email=email,
                date_of_birth=lead.date_of_birth,
                address=f"Sector {(idx % 9) + 1}, {area}, Pune",
                pickup_address=f"{area}, Pune",
                requires_pickup=(idx % 2 == 0),
                has_learner_license=(idx % 2 == 0),
                licence_status=(
                    StudentLicenceStatus.LL_ISSUED
                    if idx % 2 == 0
                    else StudentLicenceStatus.NONE
                ),
                preferred_instructor_gender=GenderPreference.ANY,
                is_active=True,
                created_at=created_ts + timedelta(hours=4),
            )
            db.add(stu)
            db.flush()

            enr = Enrollment(
                enrollment_number=f"FG-ENR-M{today.strftime('%y%m')}{idx + 10:03d}",
                student_id=stu.id,
                course_id=course.id,
                course_code_snapshot=course.code,
                course_name_snapshot=course.name,
                unit_price_snapshot=course.price,
                included_govt_fee_snapshot=course.included_govt_fee_amount,
                quantity=1,
                total_price=course.price,
                status=EnrollmentStatus.ACTIVE if idx < 15 else EnrollmentStatus.PENDING_PAYMENT,
                created_by_id=actor_id,
                activated_by_id=actor_id if idx < 15 else None,
                activated_at=created_ts + timedelta(hours=5) if idx < 15 else None,
                created_at=created_ts + timedelta(hours=5),
            )
            db.add(enr)
            db.flush()

            for ccomp in comps_by_course[course.id]:
                ec = EnrollmentComponent(
                    enrollment_id=enr.id,
                    source_component_id=ccomp.id,
                    component_type=ccomp.component_type.value,
                    label=ccomp.label,
                    quantity=ccomp.quantity,
                    duration_minutes=ccomp.duration_minutes,
                    vehicle_type=ccomp.vehicle_type,
                )
                db.add(ec)
                db.flush()
                if enr.status == EnrollmentStatus.ACTIVE:
                    db.add(
                        CreditLedgerEntry(
                            enrollment_id=enr.id,
                            enrollment_component_id=ec.id,
                            delta=ccomp.quantity,
                            reason=CreditEntryReason.ENROLLMENT_GRANT,
                            notes=f"Activated cohort enrolment {enr.enrollment_number}",
                            idempotency_key=f"cohort-grant:{enr.id}:{ec.id}",
                            created_by_id=actor_id,
                        )
                    )

            govt_amt = min(course.included_govt_fee_amount, course.price)
            school_amt = (course.price - govt_amt).quantize(Decimal("0.01"))
            tax_amt = (school_amt * Decimal("0.18")).quantize(Decimal("0.01"))
            total_amt = (school_amt + tax_amt + govt_amt).quantize(Decimal("0.01"))
            paid_amt = (
                total_amt
                if idx < 10
                else ((total_amt * Decimal("0.50")).quantize(Decimal("0.01")) if idx < 15 else Decimal("0.00"))
            )
            inv_status = (
                InvoiceStatus.PAID
                if paid_amt >= total_amt
                else (InvoiceStatus.PARTIALLY_PAID if paid_amt > 0 else InvoiceStatus.ISSUED)
            )
            inv = Invoice(
                invoice_number=f"FG-INV-C{today.strftime('%y%m')}{idx + 10:03d}",
                student_id=stu.id,
                enrollment_id=enr.id,
                currency="INR",
                subtotal_amount=school_amt,
                tax_amount=tax_amt,
                govt_fee_amount=govt_amt,
                total_amount=total_amt,
                paid_amount=paid_amt,
                refunded_amount=Decimal("0.00"),
                status=inv_status,
                issued_at=created_ts + timedelta(hours=5),
                created_by_id=actor_id,
            )
            db.add(inv)
            db.flush()

            db.add(
                InvoiceLineItem(
                    invoice_id=inv.id,
                    category=(
                        RevenueCategory.REFRESHER_LESSON
                        if course.pricing_model == CoursePricingModel.PER_LESSON
                        else RevenueCategory.COURSE_FEE
                    ),
                    description=f"{course.name} ({enr.enrollment_number}) - School Training Fee",
                    quantity=1,
                    unit_price=school_amt,
                    is_govt_fee=False,
                    is_taxable=True,
                    tax_rate_percent=Decimal("18.00"),
                    line_subtotal=school_amt,
                    line_tax=tax_amt,
                    line_total=(school_amt + tax_amt).quantize(Decimal("0.01")),
                )
            )
            if govt_amt > Decimal("0.00"):
                db.add(
                    InvoiceLineItem(
                        invoice_id=inv.id,
                        category=RevenueCategory.GOVT_RTO_FEE,
                        description="Included Government RTO Licence & Test Fee Allocation",
                        quantity=1,
                        unit_price=govt_amt,
                        is_govt_fee=True,
                        is_taxable=False,
                        tax_rate_percent=Decimal("0.00"),
                        line_subtotal=govt_amt,
                        line_tax=Decimal("0.00"),
                        line_total=govt_amt,
                    )
                )
            if paid_amt > Decimal("0.00"):
                methods = [PaymentMethod.UPI, PaymentMethod.CARD, PaymentMethod.CASH]
                db.add(
                    Payment(
                        receipt_number=f"FG-RCPT-C{today.strftime('%y%m')}{idx + 10:03d}",
                        invoice_id=inv.id,
                        student_id=stu.id,
                        amount=paid_amt,
                        payment_method=methods[idx % len(methods)],
                        status=PaymentStatus.CONFIRMED,
                        reference_number=f"DEMO-{idx + 101}",
                        idempotency_key=f"demo-cohort-pay:{inv.id}",
                        paid_at=created_ts + timedelta(hours=5),
                        recorded_by_id=actor_id,
                    )
                )

        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed rich FirstGear operational demo data.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Truncate operational demo tables (dev only) before re-seeding cleanly.",
    )
    args = parser.parse_args()
    if args.reset:
        _reset_operational_demo_tables()
    seed_demo_operations()
