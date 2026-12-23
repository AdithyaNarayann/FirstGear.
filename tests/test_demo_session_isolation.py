from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select

from app.core.config import settings
from app.core.rate_limit import login_rate_limiter
from app.core.security import create_access_token, hash_password
from app.core.timezone import business_today
from app.demo.manager import demo_session_manager
from app.main import app
from app.modules.admissions.models import Lead
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Student


@pytest.fixture()
def demo_client(clean_db_and_overrides):
    """Enable isolated demo mode for tests in this module without touching PG baseline fixtures."""
    prev_enabled = settings.DEMO_ISOLATION_ENABLED
    prev_ttl = settings.DEMO_SESSION_TTL_SECONDS
    prev_max = settings.DEMO_MAX_ACTIVE_SESSIONS
    settings.DEMO_ISOLATION_ENABLED = True
    demo_session_manager.clear_all()
    login_rate_limiter.reset()
    try:
        with TestClient(app) as c:
            yield c
    finally:
        demo_session_manager.clear_all()
        settings.DEMO_ISOLATION_ENABLED = prev_enabled
        settings.DEMO_SESSION_TTL_SECONDS = prev_ttl
        settings.DEMO_MAX_ACTIVE_SESSIONS = prev_max


def _demo_login(client: TestClient, email: str, password: str) -> tuple[dict[str, str], dict]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data


def _capture_pg_queries(engine):
    executed: list[str] = []

    def _listener(conn, cursor, statement, parameters, context, executemany):
        executed.append(statement)

    event.listen(engine, "before_cursor_execute", _listener)
    return executed, _listener


def test_reviewer_creates_student_and_persists_across_session_without_touching_pg(
    demo_client, test_engine, TestSessionLocal
):
    pg_queries, listener = _capture_pg_queries(test_engine)
    try:
        hdrs_a, login_a = _demo_login(
            demo_client, "admin@firstgear.com", "AdminPass@12345"
        )
        assert login_a["is_demo"] is True
        assert login_a["demo_session_id"]

        initial_list = demo_client.get("/api/v1/students/", headers=hdrs_a)
        assert initial_list.status_code == 200, initial_list.text
        initial_total = initial_list.json()["total"]
        assert initial_total >= 20

        created = demo_client.post(
            "/api/v1/students/",
            json={
                "full_name": "Demo Reviewer Student Alpha",
                "phone": "9811112233",
                "email": "alpha.reviewer@example.com",
                "requires_pickup": True,
                "pickup_address": "Baner, Pune",
            },
            headers=hdrs_a,
        )
        assert created.status_code == 201, created.text
        student_id = created.json()["id"]

        fetched = demo_client.get(f"/api/v1/students/{student_id}", headers=hdrs_a)
        assert fetched.status_code == 200
        assert fetched.json()["full_name"] == "Demo Reviewer Student Alpha"

        patched = demo_client.patch(
            f"/api/v1/students/{student_id}",
            json={"full_name": "Demo Reviewer Student Updated"},
            headers=hdrs_a,
        )
        assert patched.status_code == 200
        assert patched.json()["full_name"] == "Demo Reviewer Student Updated"

        search_resp = demo_client.get(
            "/api/v1/search/?q=Demo Reviewer Student Updated", headers=hdrs_a
        )
        assert search_resp.status_code == 200, search_resp.text
        student_hits = [
            item
            for item in search_resp.json()["results"]
            if item["type"] == "student"
        ]
        assert any(hit["id"] == student_id for hit in student_hits)

        after_list = demo_client.get("/api/v1/students/?page_size=100", headers=hdrs_a)
        assert after_list.status_code == 200
        assert after_list.json()["total"] == initial_total + 1

        assert len(pg_queries) == 0, f"Demo requests touched PG: {pg_queries}"
    finally:
        event.remove(test_engine, "before_cursor_execute", listener)

    # Confirm PostgreSQL database still has zero students
    pg_db = TestSessionLocal()
    try:
        assert pg_db.scalar(select(func.count(Student.id))) == 0
    finally:
        pg_db.close()


def test_reviewers_are_completely_isolated_from_each_other(demo_client, test_engine):
    pg_queries, listener = _capture_pg_queries(test_engine)
    try:
        hdrs_a, login_a = _demo_login(
            demo_client, "admin@firstgear.com", "AdminPass@12345"
        )
        hdrs_b, login_b = _demo_login(
            demo_client, "admin@firstgear.com", "AdminPass@12345"
        )
        assert login_a["demo_session_id"] != login_b["demo_session_id"]

        # Reviewer A creates a student, lead, and uploaded document (isolated blob storage)
        stu_a = demo_client.post(
            "/api/v1/students/",
            json={
                "full_name": "Only In Session A",
                "phone": "9811119900",
                "email": "only.a@example.com",
            },
            headers=hdrs_a,
        )
        assert stu_a.status_code == 201, stu_a.text
        stu_a_id = stu_a.json()["id"]

        doc_a = demo_client.post(
            "/api/v1/documents/upload",
            data={
                "owner_type": "student",
                "owner_id": str(stu_a_id),
                "document_type": "identity_proof",
            },
            files={
                "file": (
                    "session_a_id.pdf",
                    b"%PDF-1.4 secret-session-a-bytes",
                    "application/pdf",
                )
            },
            headers=hdrs_a,
        )
        assert doc_a.status_code == 201, doc_a.text
        doc_a_id = doc_a.json()["id"]

        # Reviewer B cannot see Reviewer A's student or download A's document
        list_b = demo_client.get(
            "/api/v1/students/?q=Only In Session A", headers=hdrs_b
        )
        assert list_b.status_code == 200
        assert list_b.json()["total"] == 0

        doc_get_b = demo_client.get(
            f"/api/v1/documents/{doc_a_id}/download", headers=hdrs_b
        )
        assert doc_get_b.status_code == 404

        # Reviewer B edits a seeded student and removes its guardian link
        seeded_b = demo_client.get(
            "/api/v1/students/?q=Aarav Kulkarni", headers=hdrs_b
        ).json()["items"]
        assert len(seeded_b) >= 1
        target_id = seeded_b[0]["id"]
        original_name = seeded_b[0]["full_name"]

        guardians_b = demo_client.get(
            f"/api/v1/students/{target_id}/guardians", headers=hdrs_b
        )
        assert guardians_b.status_code == 200
        assert len(guardians_b.json()) >= 1
        guardian_id = guardians_b.json()[0]["guardian_id"]

        assert (
            demo_client.patch(
                f"/api/v1/students/{target_id}",
                json={"full_name": "Modified By Reviewer B"},
                headers=hdrs_b,
            ).status_code
            == 200
        )
        assert (
            demo_client.delete(
                f"/api/v1/students/{target_id}/guardians/{guardian_id}",
                headers=hdrs_b,
            ).status_code
            == 200
        )
        assert (
            demo_client.get(
                f"/api/v1/students/{target_id}/guardians", headers=hdrs_b
            ).json()
            == []
        )

        # Reviewer A's view of that same canonical student and guardian link is untouched
        stu_view_a = demo_client.get(
            f"/api/v1/students/{target_id}", headers=hdrs_a
        ).json()
        assert stu_view_a["full_name"] == original_name
        guardians_a = demo_client.get(
            f"/api/v1/students/{target_id}/guardians", headers=hdrs_a
        ).json()
        assert len(guardians_a) >= 1

        # Reviewer A's uploaded document downloads cleanly with A's bytes
        dl_a = demo_client.get(
            f"/api/v1/documents/{doc_a_id}/download", headers=hdrs_a
        )
        assert dl_a.status_code == 200
        assert dl_a.content == b"%PDF-1.4 secret-session-a-bytes"
        assert len(pg_queries) == 0
    finally:
        event.remove(test_engine, "before_cursor_execute", listener)


def test_browser_refresh_restores_canonical_demo_dataset_and_invalidates_old_session(
    demo_client,
):
    hdrs_old, login_old = _demo_login(
        demo_client, "reception@firstgear.com", "Reception@12345"
    )
    baseline_total = demo_client.get("/api/v1/students/", headers=hdrs_old).json()[
        "total"
    ]

    seeded_first = demo_client.get(
        "/api/v1/students/?q=Aarav Kulkarni", headers=hdrs_old
    ).json()["items"][0]
    original_name = seeded_first["full_name"]

    assert (
        demo_client.post(
            "/api/v1/students/",
            json={"full_name": "Temporary Before Refresh", "phone": "9822112211"},
            headers=hdrs_old,
        ).status_code
        == 201
    )
    assert (
        demo_client.patch(
            f"/api/v1/students/{seeded_first['id']}",
            json={"full_name": "Temporary Edited Name"},
            headers=hdrs_old,
        ).status_code
        == 200
    )
    assert (
        demo_client.get("/api/v1/students/", headers=hdrs_old).json()["total"]
        == baseline_total + 1
    )

    # Simulate browser full refresh via POST /api/v1/auth/demo-refresh
    refresh_resp = demo_client.post("/api/v1/auth/demo-refresh", headers=hdrs_old)
    assert refresh_resp.status_code == 200, refresh_resp.text
    refresh_data = refresh_resp.json()
    assert refresh_data["is_demo"] is True
    assert refresh_data["demo_session_id"] != login_old["demo_session_id"]
    hdrs_fresh = {"Authorization": f"Bearer {refresh_data['access_token']}"}

    # Canonical data restored cleanly
    assert (
        demo_client.get("/api/v1/students/", headers=hdrs_fresh).json()["total"]
        == baseline_total
    )
    restored = demo_client.get(
        f"/api/v1/students/{seeded_first['id']}", headers=hdrs_fresh
    ).json()
    assert restored["full_name"] == original_name
    assert (
        demo_client.get(
            "/api/v1/students/?q=Temporary Before Refresh", headers=hdrs_fresh
        ).json()["total"]
        == 0
    )

    # Old session token is immediately invalidated (both API and refresh)
    assert (
        demo_client.get("/api/v1/students/", headers=hdrs_old).status_code == 401
    )
    assert (
        demo_client.post("/api/v1/auth/demo-refresh", headers=hdrs_old).status_code
        == 401
    )


def test_booking_payment_analytics_and_db_constraints_work_inside_demo_session(
    demo_client, test_engine, TestSessionLocal
):
    pg_queries, listener = _capture_pg_queries(test_engine)
    try:
        rec_hdrs, _ = _demo_login(
            demo_client, "reception@firstgear.com", "Reception@12345"
        )
        admin_hdrs, _ = _demo_login(
            demo_client, "admin@firstgear.com", "AdminPass@12345"
        )

        # Create student, enroll, invoice, pay -> activate -> book lesson
        stu = demo_client.post(
            "/api/v1/students/",
            json={
                "full_name": "Demo Lifecycle Learner",
                "phone": "9812340001",
                "email": "lifecycle.demo@example.com",
            },
            headers=rec_hdrs,
        )
        assert stu.status_code == 201, stu.text
        stu_id = stu.json()["id"]

        courses = demo_client.get("/api/v1/courses/", headers=rec_hdrs).json()
        car_course = next(c for c in courses if c["code"] == "CAR_LEARNER")
        enr = demo_client.post(
            "/api/v1/enrollments/",
            json={"student_id": stu_id, "course_id": car_course["id"]},
            headers=rec_hdrs,
        )
        assert enr.status_code == 201, enr.text
        enr_id = enr.json()["id"]

        inv = demo_client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr_id}",
            json={"tax_rate_percent": "18.00", "is_taxable": True},
            headers=rec_hdrs,
        )
        assert inv.status_code == 201, inv.text
        inv_id = inv.json()["id"]

        pay = demo_client.post(
            f"/api/v1/finance/invoices/{inv_id}/payments",
            json={
                "amount": "4425.00",
                "payment_method": "upi",
                "idempotency_key": "demo-iso-pay-1",
            },
            headers=rec_hdrs,
        )
        assert pay.status_code == 201, pay.text

        enr_after = demo_client.get(
            f"/api/v1/enrollments/{enr_id}", headers=rec_hdrs
        ).json()
        assert enr_after["status"] == "active"

        target_day = (business_today() + timedelta(days=5)).isoformat()
        slots = demo_client.get(
            "/api/v1/scheduling/available-slots",
            params={
                "target_date": target_day,
                "duration_minutes": 45,
                "vehicle_category": "dual_control_car",
            },
            headers=rec_hdrs,
        )
        assert slots.status_code == 200, slots.text
        assert len(slots.json()) > 0
        slot = slots.json()[0]

        booking = demo_client.post(
            "/api/v1/scheduling/bookings",
            json={
                "enrollment_id": enr_id,
                "start_time": slot["start_time"],
                "instructor_id": slot["available_instructor_ids"][0],
                "vehicle_id": slot["available_vehicle_ids"][0],
                "pickup_required": False,
            },
            headers=rec_hdrs,
        )
        assert booking.status_code == 201, booking.text

        # Overlapping booking for the exact same instructor/slot must be rejected cleanly
        conflict = demo_client.post(
            "/api/v1/scheduling/bookings",
            json={
                "enrollment_id": enr_id,
                "start_time": slot["start_time"],
                "instructor_id": slot["available_instructor_ids"][0],
                "vehicle_id": slot["available_vehicle_ids"][0],
                "pickup_required": False,
            },
            headers=rec_hdrs,
        )
        assert conflict.status_code in (400, 409)

        # Analytics endpoints exercising func.extract('epoch', ...) in SQLite dialect
        dashboard = demo_client.get("/api/v1/analytics/dashboard", headers=admin_hdrs)
        assert dashboard.status_code == 200, dashboard.text
        inst_metrics = demo_client.get("/api/v1/analytics/instructors", headers=admin_hdrs)
        assert inst_metrics.status_code == 200, inst_metrics.text
        veh_metrics = demo_client.get("/api/v1/analytics/vehicles", headers=admin_hdrs)
        assert veh_metrics.status_code == 200, veh_metrics.text

        assert len(pg_queries) == 0, f"Demo lifecycle queries touched PG: {pg_queries}"
    finally:
        event.remove(test_engine, "before_cursor_execute", listener)

    pg_db = TestSessionLocal()
    try:
        assert pg_db.scalar(select(func.count(Student.id))) == 0
    finally:
        pg_db.close()


def test_role_restrictions_remain_enforced_in_demo_sessions(demo_client):
    student_hdrs, _ = _demo_login(demo_client, "student@firstgear.com", "Student@12345")
    assert demo_client.get("/api/v1/auth/me", headers=student_hdrs).status_code == 200
    assert demo_client.get("/api/v1/enrollments/", headers=student_hdrs).status_code == 200
    assert (
        demo_client.post(
            "/api/v1/students/",
            json={"full_name": "Unauthorized Create", "phone": "9800001122"},
            headers=student_hdrs,
        ).status_code
        == 403
    )
    assert (
        demo_client.get("/api/v1/analytics/dashboard", headers=student_hdrs).status_code
        == 403
    )
    assert demo_client.get("/api/v1/users/", headers=student_hdrs).status_code == 403

    inst_hdrs, _ = _demo_login(
        demo_client, "anita.sharma@firstgear.com", "Instructor@12345"
    )
    assert demo_client.get("/api/v1/scheduling/bookings", headers=inst_hdrs).status_code == 200
    assert (
        demo_client.post(
            "/api/v1/fleet/vehicles",
            json={
                "registration_number": "MH12XX0001",
                "vehicle_type": "dual_control_car",
                "brand": "Tata",
                "model": "Tiago",
                "transmission_type": "manual",
                "fuel_type": "petrol",
                "is_dual_control": True,
            },
            headers=inst_hdrs,
        ).status_code
        == 403
    )

    parent_hdrs, _ = _demo_login(demo_client, "parent@firstgear.com", "Parent@12345")
    assert demo_client.get("/api/v1/auth/me", headers=parent_hdrs).status_code == 200
    assert demo_client.get("/api/v1/analytics/dashboard", headers=parent_hdrs).status_code == 403


def test_session_expiration_and_logout_remove_temporary_data(demo_client):
    settings.DEMO_SESSION_TTL_SECONDS = 1
    hdrs, login_data = _demo_login(
        demo_client, "admin@firstgear.com", "AdminPass@12345"
    )
    assert (
        demo_client.post(
            "/api/v1/students/",
            json={"full_name": "Expiring Demo Student", "phone": "9811998877"},
            headers=hdrs,
        ).status_code
        == 201
    )
    assert demo_session_manager.active_session_count() == 1

    time.sleep(1.15)
    removed = demo_session_manager.cleanup_expired_sessions()
    assert removed >= 1
    assert demo_session_manager.active_session_count() == 0
    assert demo_client.get("/api/v1/students/", headers=hdrs).status_code == 401
    assert demo_client.post("/api/v1/auth/demo-refresh", headers=hdrs).status_code == 401

    # Restore higher TTL and verify explicit logout also removes temporary session
    settings.DEMO_SESSION_TTL_SECONDS = 1800
    hdrs2, _ = _demo_login(demo_client, "reception@firstgear.com", "Reception@12345")
    assert demo_session_manager.active_session_count() == 1
    assert demo_client.post("/api/v1/auth/logout", headers=hdrs2).status_code == 200
    assert demo_session_manager.active_session_count() == 0
    assert demo_client.get("/api/v1/students/", headers=hdrs2).status_code == 401


def test_concurrent_requests_inside_single_demo_session(demo_client):
    hdrs, _ = _demo_login(demo_client, "admin@firstgear.com", "AdminPass@12345")
    paths = [
        "/api/v1/analytics/dashboard",
        "/api/v1/students/",
        "/api/v1/instructors/",
        "/api/v1/fleet/vehicles",
        "/api/v1/scheduling/bookings",
        "/api/v1/finance/invoices",
        "/api/v1/enquiries/",
        "/api/v1/courses/",
    ]

    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(
            pool.map(lambda p: demo_client.get(p, headers=hdrs), paths)
        )

    for path, resp in zip(paths, responses):
        assert resp.status_code == 200, f"{path} failed: {resp.status_code} {resp.text}"


def test_non_demo_users_persist_to_postgres_and_demo_never_mutates_real_db(
    demo_client, TestSessionLocal
):
    # Public signup cannot hijack reserved demo emails into PostgreSQL
    hijack = demo_client.post(
        "/api/v1/auth/register",
        json={
            "email": "admin@firstgear.com",
            "password": "Password@123",
            "full_name": "Fake Admin",
            "role": "student",
        },
    )
    assert hijack.status_code == 409

    # Create a real non-demo staff account in PG and a real public student via /register
    pg_db = TestSessionLocal()
    try:
        real_rec = User(
            email="real.staff@school.example",
            password_hash=hash_password("RealStaff@123"),
            full_name="Real Staff Member",
            phone="9899001122",
            role=UserRole.RECEPTIONIST,
            is_active=True,
        )
        pg_db.add(real_rec)
        pg_db.commit()
    finally:
        pg_db.close()

    reg_real = demo_client.post(
        "/api/v1/auth/register",
        json={
            "email": "real.learner@example.com",
            "password": "RealUser@123",
            "full_name": "Real Registered Learner",
            "role": "student",
        },
    )
    assert reg_real.status_code == 201, reg_real.text

    real_hdrs, real_login = _demo_login(
        demo_client, "real.staff@school.example", "RealStaff@123"
    )
    assert real_login["is_demo"] is False
    assert real_login["demo_session_id"] is None

    # Real user creates a student -> persisted permanently to PostgreSQL
    pg_student = demo_client.post(
        "/api/v1/students/",
        json={
            "full_name": "Permanent PG Student",
            "phone": "9845001122",
            "email": "permanent.pg@example.com",
        },
        headers=real_hdrs,
    )
    assert pg_student.status_code == 201, pg_student.text
    pg_student_id = pg_student.json()["id"]

    # Demo user creates/deletes inside demo session AND links a student user via /register
    demo_rec_hdrs, _ = _demo_login(
        demo_client, "reception@firstgear.com", "Reception@12345"
    )
    # Demo session does NOT see the real PG student
    assert (
        demo_client.get(
            f"/api/v1/students/{pg_student_id}", headers=demo_rec_hdrs
        ).json()["full_name"]
        != "Permanent PG Student"
        if demo_client.get(
            f"/api/v1/students/{pg_student_id}", headers=demo_rec_hdrs
        ).status_code
        == 200
        else True
    )
    assert (
        demo_client.get(
            "/api/v1/students/?q=Permanent PG Student", headers=demo_rec_hdrs
        ).json()["total"]
        == 0
    )

    # Receptionist creating a student login from StudentDetailPage while in demo goes to demo DB, NOT PG
    demo_stu_reg = demo_client.post(
        "/api/v1/auth/register",
        json={
            "email": "temp.demo.login@example.com",
            "password": "Password@123",
            "full_name": "Temp Demo Login",
            "role": "student",
        },
        headers=demo_rec_hdrs,
    )
    assert demo_stu_reg.status_code == 201, demo_stu_reg.text

    # Simulated backend restart clears all in-memory demo sessions
    demo_session_manager.clear_all()

    # Non-demo PG data remains completely intact
    pg_db2 = TestSessionLocal()
    try:
        persisted_stu = pg_db2.scalar(
            select(Student).where(Student.full_name == "Permanent PG Student")
        )
        assert persisted_stu is not None
        assert pg_db2.scalar(select(func.count(Lead.id))) == 0
        assert (
            pg_db2.scalar(
                select(User).where(User.email == "temp.demo.login@example.com")
            )
            is None
        )
        assert (
            pg_db2.scalar(
                select(User).where(User.email == "real.learner@example.com")
            )
            is not None
        )
    finally:
        pg_db2.close()

    # Expired/forged demo JWT sent to unauthenticated /register is rejected (401), never writing PG
    bad_demo_token = create_access_token(
        user_id=1,
        role="receptionist",
        is_demo=True,
        demo_session_id="nonexistent-sid",
        demo_email="reception@firstgear.com",
    )
    assert (
        demo_client.post(
            "/api/v1/auth/register",
            json={
                "email": "should.fail@example.com",
                "password": "Password@123",
                "full_name": "Should Fail",
                "role": "student",
            },
            headers={"Authorization": f"Bearer {bad_demo_token}"},
        ).status_code
        == 401
    )
