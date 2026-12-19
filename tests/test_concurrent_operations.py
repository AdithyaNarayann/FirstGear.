from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import threading

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import auth_headers


def _setup_race_fixtures(client: TestClient):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst1 = client.post(
        "/api/v1/instructors/",
        json={
            "email": "race_inst1@firstgear.com",
            "password": "Password@123",
            "full_name": "Race Instructor One",
            "phone": "9810101001",
            "gender": "male",
            "licence_number": "MH12-RAC-1",
            "licence_expiry": "2032-01-01",
            "experience_years": 5,
            "joining_date": "2024-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "300.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()

    inst2 = client.post(
        "/api/v1/instructors/",
        json={
            "email": "race_inst2@firstgear.com",
            "password": "Password@123",
            "full_name": "Race Instructor Two",
            "phone": "9810101002",
            "gender": "female",
            "licence_number": "MH12-RAC-2",
            "licence_expiry": "2032-01-01",
            "experience_years": 6,
            "joining_date": "2024-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "350.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()

    for ins in (inst1, inst2):
        for dow in range(7):
            client.post(
                "/api/v1/scheduling/shifts",
                json={
                    "instructor_id": ins["id"],
                    "shift_type": "morning",
                    "day_of_week": dow,
                    "start_time": "06:00:00",
                    "end_time": "14:00:00",
                },
                headers=rec_hdrs,
            )

    car1 = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12RC001",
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
            "registration_number": "MH12RC002",
            "vehicle_type": "dual_control_car",
            "brand": "Hyundai",
            "model": "i20",
            "transmission_type": "manual",
            "fuel_type": "cng",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    car_course = [
        c
        for c in client.get("/api/v1/courses/", headers=rec_hdrs).json()
        if c["code"] == "CAR_LEARNER"
    ][0]

    learners = []
    for idx in (1, 2):
        u = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"race_stu{idx}@example.com",
                "password": "Password@123",
                "role": "student",
            },
        ).json()
        stu = client.post(
            "/api/v1/students/",
            json={
                "full_name": f"Race Student {idx}",
                "phone": f"982020200{idx}",
                "email": f"race_stu{idx}@example.com",
                "date_of_birth": "1999-05-05",
            },
            headers=rec_hdrs,
        ).json()
        client.post(
            f"/api/v1/students/{stu['id']}/account",
            json={"user_id": u["id"]},
            headers=admin_hdrs,
        )
        enr = client.post(
            "/api/v1/enrollments/",
            json={"student_id": stu["id"], "course_id": car_course["id"]},
            headers=rec_hdrs,
        ).json()
        inv = client.post(
            f"/api/v1/finance/invoices/from-enrollment/{enr['id']}",
            json={"is_taxable": True, "tax_rate_percent": "18.00"},
            headers=rec_hdrs,
        ).json()
        learners.append(
            {
                "student": stu,
                "enr": enr,
                "inv": inv,
                "headers": auth_headers(client, f"race_stu{idx}@example.com", "Password@123"),
            }
        )

    skills = client.get("/api/v1/lessons/skills", headers=rec_hdrs).json()

    return {
        "admin_hdrs": admin_hdrs,
        "rec_hdrs": rec_hdrs,
        "inst1": inst1,
        "inst2": inst2,
        "inst1_hdrs": auth_headers(client, "race_inst1@firstgear.com", "Password@123"),
        "car1": car1,
        "car2": car2,
        "l1": learners[0],
        "l2": learners[1],
        "skill_id": skills[0]["id"],
    }


def _activate_via_payment(client: TestClient, rec_hdrs: dict, inv_id: int, key: str):
    r = client.post(
        f"/api/v1/finance/invoices/{inv_id}/payments",
        json={
            "amount": "4500.00",
            "payment_method": "upi",
            "idempotency_key": key,
        },
        headers=rec_hdrs,
    )
    assert r.status_code == 201, r.text


def test_concurrent_same_instructor_and_same_vehicle_distinct_students(client):
    fx = _setup_race_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]
    _activate_via_payment(client, rec_hdrs, fx["l1"]["inv"]["id"], "act-l1")
    _activate_via_payment(client, rec_hdrs, fx["l2"]["inv"]["id"], "act-l2")

    # Case 1: Two distinct students race for same instructor on DIFFERENT cars -> only 1 succeeds
    barrier1 = threading.Barrier(2)

    def race_instructor(args):
        enr_id, veh_id, hdrs = args
        with TestClient(app) as local_client:
            barrier1.wait()
            return local_client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_id,
                    "start_time": "2027-04-10T08:00:00+05:30",
                    "instructor_id": fx["inst1"]["id"],
                    "vehicle_id": veh_id,
                },
                headers=hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        res1 = list(
            pool.map(
                race_instructor,
                [
                    (fx["l1"]["enr"]["id"], fx["car1"]["id"], fx["l1"]["headers"]),
                    (fx["l2"]["enr"]["id"], fx["car2"]["id"], fx["l2"]["headers"]),
                ],
            )
        )
    assert res1.count(201) == 1, f"Instructor double-booked: {res1}"
    assert res1.count(409) == 1

    # Case 2: Two distinct students race for same vehicle with DIFFERENT instructors -> only 1 succeeds
    barrier2 = threading.Barrier(2)

    def race_vehicle(args):
        enr_id, inst_id, hdrs = args
        with TestClient(app) as local_client:
            barrier2.wait()
            return local_client.post(
                "/api/v1/scheduling/bookings",
                json={
                    "enrollment_id": enr_id,
                    "start_time": "2027-04-11T08:00:00+05:30",
                    "instructor_id": inst_id,
                    "vehicle_id": fx["car1"]["id"],
                },
                headers=hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        res2 = list(
            pool.map(
                race_vehicle,
                [
                    (fx["l1"]["enr"]["id"], fx["inst1"]["id"], fx["l1"]["headers"]),
                    (fx["l2"]["enr"]["id"], fx["inst2"]["id"], fx["l2"]["headers"]),
                ],
            )
        )
    assert res2.count(201) == 1, f"Vehicle double-booked: {res2}"
    assert res2.count(409) == 1


def test_concurrent_payment_credit_allocation_and_idempotency(client):
    fx = _setup_race_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]
    inv_id = fx["l1"]["inv"]["id"]
    enr_id = fx["l1"]["enr"]["id"]

    # Case A: 4 simultaneous payment retries with SAME idempotency key -> only 1 payment created, 20 credits granted once
    barrier_idem = threading.Barrier(4)

    def retry_payment(_):
        with TestClient(app) as local_client:
            barrier_idem.wait()
            return local_client.post(
                f"/api/v1/finance/invoices/{inv_id}/payments",
                json={
                    "amount": "4425.00",
                    "payment_method": "upi",
                    "idempotency_key": "concurrent-half-pay-key",
                },
                headers=rec_hdrs,
            )

    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(retry_payment, range(4)))

    assert all(r.status_code == 201 for r in responses)
    receipt_ids = {r.json()["id"] for r in responses}
    assert len(receipt_ids) == 1, "Idempotency race created duplicate payments"

    # Case B: Remaining 4425 balance settled concurrently by 2 distinct payment attempts -> 1 settles invoice, 1 rejected (409)
    barrier_rem = threading.Barrier(2)

    def settle_remaining(key: str):
        with TestClient(app) as local_client:
            barrier_rem.wait()
            return local_client.post(
                f"/api/v1/finance/invoices/{inv_id}/payments",
                json={
                    "amount": "4425.00",
                    "payment_method": "card",
                    "idempotency_key": key,
                },
                headers=rec_hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        settle_codes = list(pool.map(settle_remaining, ["rem-key-1", "rem-key-2"]))

    assert settle_codes.count(201) == 1, settle_codes
    assert settle_codes.count(409) == 1, settle_codes

    inv = client.get(f"/api/v1/finance/invoices/{inv_id}", headers=rec_hdrs).json()
    assert inv["status"] == "paid"
    assert Decimal(inv["paid_amount"]) == Decimal("8850.00")
    assert Decimal(inv["outstanding_balance"]) == Decimal("0.00")

    credits = client.get(f"/api/v1/enrollments/{enr_id}/credits", headers=rec_hdrs).json()
    dl = [c for c in credits if c["component_type"] == "driving_lesson"][0]
    sim = [c for c in credits if c["component_type"] == "simulator_session"][0]
    assert dl["balance"] == 20
    assert sim["balance"] == 4


def test_concurrent_lesson_completion_and_cancel_vs_complete(client):
    fx = _setup_race_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]
    inst_hdrs = fx["inst1_hdrs"]
    enr_id = fx["l1"]["enr"]["id"]
    _activate_via_payment(client, rec_hdrs, fx["l1"]["inv"]["id"], "act-comp-1")

    # Booking 1: concurrent duplicate completion -> 1 succeeds (200), 1 fails (409), 19 credits left
    b1 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr_id,
            "start_time": "2027-04-12T08:00:00+05:30",
            "instructor_id": fx["inst1"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=rec_hdrs,
    ).json()

    barrier_comp = threading.Barrier(2)

    def complete_once(_):
        with TestClient(app) as local_client:
            barrier_comp.wait()
            return local_client.post(
                f"/api/v1/lessons/bookings/{b1['id']}/complete",
                json={
                    "overall_rating": 4,
                    "summary_notes": "Solid steering",
                    "skills_practised": [
                        {"skill_id": fx["skill_id"], "rating": 4, "weak_area_flagged": False}
                    ],
                },
                headers=inst_hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        comp_codes = list(pool.map(complete_once, range(2)))

    assert comp_codes.count(200) == 1, comp_codes
    assert comp_codes.count(409) == 1, comp_codes

    # Booking 2: concurrent cancel vs complete -> exactly 1 succeeds (200), 1 rejected (409)
    b2 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr_id,
            "start_time": "2027-04-13T08:00:00+05:30",
            "instructor_id": fx["inst1"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=rec_hdrs,
    ).json()

    barrier_race = threading.Barrier(2)

    def cancel_worker():
        with TestClient(app) as local_client:
            barrier_race.wait()
            return local_client.post(
                f"/api/v1/scheduling/bookings/{b2['id']}/cancel",
                json={"reason": "Student requested change"},
                headers=rec_hdrs,
            ).status_code

    def complete_worker():
        with TestClient(app) as local_client:
            barrier_race.wait()
            return local_client.post(
                f"/api/v1/lessons/bookings/{b2['id']}/complete",
                json={
                    "overall_rating": 5,
                    "summary_notes": "Completed smoothly",
                    "skills_practised": [
                        {"skill_id": fx["skill_id"], "rating": 5, "weak_area_flagged": False}
                    ],
                },
                headers=inst_hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(cancel_worker)
        f2 = pool.submit(complete_worker)
        cancel_code = f1.result()
        complete_code = f2.result()

    assert {cancel_code, complete_code} == {200, 409}, (cancel_code, complete_code)

    credits = client.get(f"/api/v1/enrollments/{enr_id}/credits", headers=rec_hdrs).json()
    dl = [c for c in credits if c["component_type"] == "driving_lesson"][0]
    # b1 consumed 1 credit; b2 either early-cancelled (0) or completed (1), never negative or double-consumed
    expected_balance = 19 if cancel_code == 200 else 18
    assert dl["balance"] == expected_balance


def test_concurrent_enquiry_conversion_prevent_duplicate(client):
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")
    lead = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "Concurrent Lead",
            "phone": "9810998877",
            "email": "concur_lead@example.com",
            "date_of_birth": "1997-08-15",
            "source": "phone",
            "vehicle_interest": "car",
            "requested_trial": False,
        },
        headers=rec_hdrs,
    ).json()

    barrier = threading.Barrier(3)

    def convert_once(_):
        with TestClient(app) as local_client:
            barrier.wait()
            return local_client.post(
                f"/api/v1/enquiries/{lead['id']}/convert",
                json={"address": "Baner, Pune", "requires_pickup": False},
                headers=rec_hdrs,
            ).status_code

    with ThreadPoolExecutor(max_workers=3) as pool:
        codes = list(pool.map(convert_once, range(3)))

    assert codes.count(201) == 1, codes
    assert codes.count(409) == 2, codes

    students = client.get("/api/v1/students/?q=Concurrent Lead", headers=rec_hdrs).json()
    assert students["total"] == 1


def test_leave_approval_and_breakdown_notify_student_and_flag_reassignment(client):
    fx = _setup_race_fixtures(client)
    rec_hdrs = fx["rec_hdrs"]
    inst1_hdrs = fx["inst1_hdrs"]
    l1_hdrs = fx["l1"]["headers"]
    _activate_via_payment(client, rec_hdrs, fx["l1"]["inv"]["id"], "act-notif-1")

    # Book lesson on inst1 + car1 for l1
    b = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": fx["l1"]["enr"]["id"],
            "start_time": "2027-04-15T08:00:00+05:30",
            "instructor_id": fx["inst1"]["id"],
            "vehicle_id": fx["car1"]["id"],
        },
        headers=rec_hdrs,
    ).json()

    # Vehicle breakdown reassigns to car2 AND queues notification to the student account
    brk = client.post(
        f"/api/v1/fleet/vehicles/{fx['car1']['id']}/breakdown",
        json={"description": "Battery dead", "auto_reassign_upcoming": True},
        headers=rec_hdrs,
    )
    assert brk.status_code == 200
    assert b["id"] in brk.json()["reassigned_booking_ids"]

    stu_notifs = client.get("/api/v1/notifications/", headers=l1_hdrs).json()["items"]
    brk_events = [n for n in stu_notifs if n["event_type"] == "vehicle_breakdown_reassigned"]
    assert len(brk_events) == 1, f"Expected breakdown notice for student, got {stu_notifs}"

    # Instructor self-requests leave covering the booking; staff approval flags needs_reassignment & notifies student
    lv = client.post(
        "/api/v1/scheduling/leaves/request",
        json={
            "leave_type": "sick",
            "start_at": "2027-04-15T06:00:00+05:30",
            "end_at": "2027-04-15T14:00:00+05:30",
            "reason": "Medical appointment",
        },
        headers=inst1_hdrs,
    ).json()
    rev = client.patch(
        f"/api/v1/scheduling/leaves/{lv['id']}/review",
        json={"approve": True},
        headers=rec_hdrs,
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "approved"

    b_after = client.get(f"/api/v1/scheduling/bookings/{b['id']}", headers=rec_hdrs).json()
    assert b_after["needs_reassignment"] is True

    stu_notifs_after = client.get("/api/v1/notifications/", headers=l1_hdrs).json()["items"]
    lv_events = [n for n in stu_notifs_after if n["event_type"] == "instructor_leave_learner_notice"]
    assert len(lv_events) == 1, f"Expected leave notice for student, got {stu_notifs_after}"
