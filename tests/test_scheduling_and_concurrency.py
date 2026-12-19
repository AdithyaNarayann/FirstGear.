from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import auth_headers


def _setup_scheduling_fixtures(client: TestClient):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Female car instructor (morning shift) + Male car instructor (morning shift)
    inst_f = client.post(
        "/api/v1/instructors/",
        json={
            "email": "female_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Kavita Naik",
            "phone": "9810000001",
            "gender": "female",
            "licence_number": "MH12-F1",
            "licence_expiry": "2032-01-01",
            "experience_years": 6,
            "joining_date": "2022-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "350.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()
    inst_m = client.post(
        "/api/v1/instructors/",
        json={
            "email": "male_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Vikram Kale",
            "phone": "9810000002",
            "gender": "male",
            "licence_number": "MH12-M1",
            "licence_expiry": "2032-01-01",
            "experience_years": 6,
            "joining_date": "2022-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "350.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()

    for inst in (inst_f, inst_m):
        for dow in range(7):
            client.post(
                "/api/v1/scheduling/shifts",
                json={
                    "instructor_id": inst["id"],
                    "shift_type": "morning",
                    "day_of_week": dow,
                    "start_time": "06:00:00",
                    "end_time": "13:00:00",
                },
                headers=rec_hdrs,
            )

    car1 = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12CAR01",
            "vehicle_type": "dual_control_car",
            "brand": "Maruti",
            "model": "Swift",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()
    car2 = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12CAR02",
            "vehicle_type": "dual_control_car",
            "brand": "Hyundai",
            "model": "i10",
            "transmission_type": "manual",
            "fuel_type": "cng",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    car_course = [
        c for c in client.get("/api/v1/courses/", headers=rec_hdrs).json() if c["code"] == "CAR_LEARNER"
    ][0]

    # Create two enrolled & active students
    students = []
    for idx in (1, 2):
        u = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"sched_s{idx}@test.com",
                "password": "Password@123",
                "role": "student",
            },
        ).json()
        s = client.post(
            "/api/v1/students/",
            json={
                "full_name": f"Learner {idx}",
                "phone": f"980000100{idx}",
                "email": f"sched_s{idx}@test.com",
                "date_of_birth": "2000-01-01",
                "preferred_instructor_gender": "female" if idx == 1 else "any",
            },
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/students/{s['id']}/account",
            json={"user_id": u["id"]},
            headers=admin_hdrs,
        )
        enr = client.post(
            "/api/v1/enrollments/",
            json={"student_id": s["id"], "course_id": car_course["id"]},
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/enrollments/{enr['id']}/activate",
            json={
                "override_payment_check": True,
                "override_reason": "Test fixture activation",
            },
            headers=admin_hdrs,
        )
        students.append({"student": s, "enr": enr, "email": f"sched_s{idx}@test.com"})

    return {
        "admin_hdrs": admin_hdrs,
        "rec_hdrs": rec_hdrs,
        "inst_f": inst_f,
        "inst_m": inst_m,
        "car1": car1,
        "car2": car2,
        "s1": students[0],
        "s2": students[1],
    }


def test_booking_conflicts_adjacent_reschedule_leave_maintenance_and_cancellation(client):
    fx = _setup_scheduling_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]
    s1_hdrs = auth_headers(client, fx["s1"]["email"], "Password@123")
    s2_hdrs = auth_headers(client, fx["s2"]["email"], "Password@123")

    # Student 1 prefers female instructor -> trying to assign male instructor fails (409)
    bad_gender = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-10T07:00:00+05:30",
            "instructor_id": fx["inst_m"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s1_hdrs,
    )
    assert bad_gender.status_code == 409

    # Outside operating hours (05:30 IST) rejected
    early_slot = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-10T05:30:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s1_hdrs,
    )
    assert early_slot.status_code == 422

    # Valid booking at 07:00-07:45 IST
    b1 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-10T07:00:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s1_hdrs,
    )
    assert b1.status_code == 201, b1.text
    b1_id = b1.json()["id"]

    # Overlapping instructor rejected (409)
    inst_conflict = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s2"]["enr"]["id"],
            "start_time": "2027-02-10T07:15:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car2"]["id"],
        },
        headers=s2_hdrs,
    )
    assert inst_conflict.status_code == 409

    # Overlapping vehicle rejected (409)
    veh_conflict = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s2"]["enr"]["id"],
            "start_time": "2027-02-10T07:15:00+05:30",
            "instructor_id": fx["inst_m"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s2_hdrs,
    )
    assert veh_conflict.status_code == 409

    # Overlapping learner rejected (409)
    learner_conflict = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-10T07:15:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car2"]["id"],
        },
        headers=s1_hdrs,
    )
    assert learner_conflict.status_code == 409

    # Adjacent slot [07:45, 08:30) allowed!
    adj = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s2"]["enr"]["id"],
            "start_time": "2027-02-10T07:45:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s2_hdrs,
    )
    assert adj.status_code == 201, adj.text

    # Student 2 CANNOT reschedule Student 1's booking (403)
    idor_resched = client.patch(
        f"/api/v1/scheduling/bookings/{b1_id}/reschedule",
        json={"new_start_time": "2027-02-10T09:00:00+05:30"},
        headers=s2_hdrs,
    )
    assert idor_resched.status_code == 403

    # Student 1 CAN reschedule own booking -> event history preserved
    resched = client.patch(
        f"/api/v1/scheduling/bookings/{b1_id}/reschedule",
        json={"new_start_time": "2027-02-10T09:00:00+05:30", "notes": "Moved to 9 AM"},
        headers=s1_hdrs,
    )
    assert resched.status_code == 200
    assert resched.json()["status"] == "rescheduled"
    events = client.get(
        f"/api/v1/scheduling/bookings/{b1_id}/events", headers=s1_hdrs
    ).json()
    assert len(events) == 2

    # Early cancellation (>= 3 hours before) -> credit NOT consumed
    cancel_early = client.post(
        f"/api/v1/scheduling/bookings/{b1_id}/cancel",
        json={"reason": "Plan changed"},
        headers=s1_hdrs,
    )
    assert cancel_early.status_code == 200
    assert cancel_early.json()["status"] == "cancelled_early"
    assert cancel_early.json()["credit_consumed"] is False

    # Late cancellation (< 3 hours before) -> credit consumed!
    # Schedule 1 hour from now (if within 06:00-20:00 IST, pick service-level or future-aware local slot;
    # here let's book a near-term slot or test exact cutoff cleanly!)
    # Find an upcoming slot >= 06:00 and < 20:00 IST within next 2 hours if possible, else verify via service call with cancelled_at
    from app.modules.scheduling.schemas import BookingCancelRequest
    from app.modules.scheduling.service import cancel_lesson_booking

    near_booking = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-11T08:00:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s1_hdrs,
    ).json()

    # Cancel 1 hour before lesson start (< 3h cutoff)
    with client as _:
        from app.modules.identity.models import User
        from sqlalchemy import select

        # Use dependency override TestSessionLocal via clean_db fixture indirectly
    # Also test via API if within window or directly verify balance after late cancel
    late_cancel_time = datetime.fromisoformat(near_booking["start_time"]) - timedelta(hours=1)
    # Call service cleanly inside test DB session
    from app.db.session import get_db

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        s1_user = db.scalar(select(User).where(User.email == fx["s1"]["email"]))
        cancelled_late = cancel_lesson_booking(
            db,
            booking_id=near_booking["id"],
            data=BookingCancelRequest(reason="Last minute emergency"),
            actor_user=s1_user,
            cancelled_at=late_cancel_time,
        )
        assert cancelled_late.status.value == "cancelled_late"
        assert cancelled_late.credit_consumed is True
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    credits = client.get(
        f"/api/v1/enrollments/{fx['s1']['enr']['id']}/credits", headers=s1_hdrs
    ).json()
    dl_credit = [c for c in credits if c["component_type"] == "driving_lesson"][0]
    assert dl_credit["balance"] == 19  # 20 granted - 1 late cancel = 19

    # Instructor leave prevents booking during leave window
    client.post(
        "/api/v1/scheduling/leaves",
        json={
            "instructor_id": fx["inst_f"]["id"],
            "leave_type": "sick",
            "start_at": "2027-02-12T06:00:00+05:30",
            "end_at": "2027-02-12T13:00:00+05:30",
            "reason": "Fever",
        },
        headers=rec_hdrs,
    )
    leave_book = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s1"]["enr"]["id"],
            "start_time": "2027-02-12T08:00:00+05:30",
            "instructor_id": fx["inst_f"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s1_hdrs,
    )
    assert leave_book.status_code == 409

    # Vehicle breakdown reassigns upcoming lesson to car2 and blocks car1
    upcoming_b = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s2"]["enr"]["id"],
            "start_time": "2027-02-13T08:00:00+05:30",
            "instructor_id": fx["inst_m"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s2_hdrs,
    ).json()

    brk = client.post(
        f"/api/v1/fleet/vehicles/{fx['car1']['id']}/breakdown",
        json={"description": "Alternator failure at 6:15 AM", "auto_reassign_upcoming": True},
        headers=rec_hdrs,
    )
    assert brk.status_code == 200, brk.text
    assert upcoming_b["id"] in brk.json()["reassigned_booking_ids"]

    # Car1 in breakdown cannot be booked
    maint_book = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["s2"]["enr"]["id"],
            "start_time": "2027-02-14T08:00:00+05:30",
            "instructor_id": fx["inst_m"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=s2_hdrs,
    )
    assert maint_book.status_code == 409


def test_concurrent_booking_attempts_prevent_double_booking(client):
    fx = _setup_scheduling_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]

    def attempt_book(enr_id: int):
        with TestClient(app) as local_client:
            return local_client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_id,
                    "start_time": "2027-03-01T08:00:00+05:30",
                    "instructor_id": fx["inst_m"]["id"],
                    "vehicle_id": fx["car1"]["id"],
                },
                headers=rec_hdrs,
            ).status_code

    # 5 concurrent booking attempts for the exact same instructor, vehicle, and slot
    targets = [
        fx["s1"]["enr"]["id"] if i % 2 == 0 else fx["s2"]["enr"]["id"]
        for i in range(5)
    ]
    # Note: s1 has female preference; override s1 enrollment test using s2 across 5 threads
    targets = [fx["s2"]["enr"]["id"]] * 5

    with ThreadPoolExecutor(max_workers=5) as pool:
        statuses = list(pool.map(attempt_book, targets))

    assert statuses.count(201) == 1, f"Expected exactly 1 success, got {statuses}"
    assert statuses.count(409) == 4, f"Expected 4 conflicts, got {statuses}"
