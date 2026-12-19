from decimal import Decimal

from tests.conftest import auth_headers


def test_enquiry_trial_conversion_and_duplicate_guards(client):
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")

    # Setup instructor + shift + car for trial lesson
    client.post(
        "/api/v1/instructors/",
        json={
            "email": "trial_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Karan Mehta",
            "phone": "9820001001",
            "gender": "male",
            "licence_number": "MH12-TRL-1",
            "licence_expiry": "2032-01-01",
            "experience_years": 4,
            "joining_date": "2023-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "300.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    )
    insts = client.get("/api/v1/instructors/", headers=rec_hdrs).json()["items"]
    inst_id = insts[0]["id"]
    for dow in range(7):
        client.post(
            "/api/v1/scheduling/shifts",
            json={
                "instructor_id": inst_id,
                "shift_type": "morning",
                "day_of_week": dow,
                "start_time": "06:00:00",
                "end_time": "13:00:00",
            },
            headers=rec_hdrs,
        )
    client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12TR9001",
            "vehicle_type": "dual_control_car",
            "brand": "Maruti",
            "model": "Swift",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    )

    lead_resp = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "Rohan Patil",
            "phone": "9890123456",
            "email": "Rohan.Patil@Example.com",
            "date_of_birth": "2000-03-14",
            "source": "whatsapp",
            "vehicle_interest": "car",
            "has_learner_license": False,
            "requested_trial": True,
            "pickup_address": "Kothrud, Pune",
            "preferred_schedule": "Morning 7 AM",
        },
        headers=rec_hdrs,
    )
    assert lead_resp.status_code == 201, lead_resp.text
    lead_id = lead_resp.json()["id"]

    # Duplicate active enquiry rejected
    dup_lead = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "rohan patil",
            "phone": "9890123456",
            "source": "phone",
            "vehicle_interest": "car",
        },
        headers=rec_hdrs,
    )
    assert dup_lead.status_code == 409

    # Search enquiry
    search = client.get("/api/v1/enquiries/?q=rohan", headers=rec_hdrs)
    assert search.status_code == 200
    assert search.json()["total"] == 1

    # Add follow-up note
    fu = client.post(
        f"/api/v1/enquiries/{lead_id}/follow-ups",
        json={"channel": "phone", "notes": "Confirmed morning trial slot"},
        headers=rec_hdrs,
    )
    assert fu.status_code == 201

    # Cannot convert before completing requested trial
    early_conv = client.post(
        f"/api/v1/enquiries/{lead_id}/convert",
        json={"address": "Kothrud, Pune"},
        headers=rec_hdrs,
    )
    assert early_conv.status_code == 409

    # Schedule trial lesson at 08:00 IST (+05:30)
    trial_book = client.post(
        f"/api/v1/enquiries/{lead_id}/trial-lesson",
        json={
            "start_time": "2027-01-15T08:00:00+05:30",
            "duration_minutes": 30,
            "pickup_required": True,
        },
        headers=rec_hdrs,
    )
    assert trial_book.status_code == 201, trial_book.text

    # Record trial result
    trial_res = client.post(
        f"/api/v1/enquiries/{lead_id}/trial-result",
        json={"result": "passed", "notes": "Comfortable with steering"},
        headers=rec_hdrs,
    )
    assert trial_res.status_code == 200
    assert trial_res.json()["status"] == "trial_completed"

    # Convert enquiry to student
    conv = client.post(
        f"/api/v1/enquiries/{lead_id}/convert",
        json={"address": "Kothrud, Pune", "requires_pickup": True},
        headers=rec_hdrs,
    )
    assert conv.status_code == 201, conv.text
    student = conv.json()
    assert student["email"] == "rohan.patil@example.com"
    assert student["lead_id"] == lead_id

    # Trial booking should now be backfilled with student_id
    tb_detail = client.get(
        f"/api/v1/scheduling/bookings/{trial_book.json()['id']}",
        headers=rec_hdrs,
    )
    assert tb_detail.json()["student_id"] == student["id"]

    # Duplicate conversion rejected
    dup_conv = client.post(
        f"/api/v1/enquiries/{lead_id}/convert",
        json={},
        headers=rec_hdrs,
    )
    assert dup_conv.status_code == 409

    # Metrics reflect 100% conversion
    metrics = client.get("/api/v1/enquiries/metrics", headers=rec_hdrs).json()
    assert metrics["converted_count"] == 1
    assert metrics["conversion_rate_percent"] == 100.0


def test_courses_snapshots_payment_gated_activation_and_credits(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Student age validation: 17yo eligible for Two-Wheeler, rejected for Car Learner
    young_student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Young Rider",
            "phone": "9811122233",
            "date_of_birth": "2009-06-01",
        },
        headers=rec_hdrs,
    ).json()

    courses = client.get("/api/v1/courses/", headers=rec_hdrs).json()
    by_code = {c["code"]: c for c in courses}
    car_course = by_code["CAR_LEARNER"]
    two_wheeler = by_code["TWO_WHEELER"]

    underage_enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": young_student["id"], "course_id": car_course["id"]},
        headers=rec_hdrs,
    )
    assert underage_enr.status_code == 422

    # Adult student
    adult = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Adult Learner",
            "phone": "9811122244",
            "email": "adult@test.com",
            "date_of_birth": "1998-01-01",
        },
        headers=rec_hdrs,
    ).json()

    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": adult["id"], "course_id": car_course["id"]},
        headers=rec_hdrs,
    )
    assert enr.status_code == 201
    enr_id = enr.json()["id"]
    assert Decimal(enr.json()["total_price"]) == Decimal("7500.00")

    # Updating course price later does NOT alter existing enrolment snapshot
    client.patch(
        f"/api/v1/courses/{car_course['id']}",
        json={"price": "9000.00"},
        headers=admin_hdrs,
    )
    fetched_enr = client.get(
        f"/api/v1/enrollments/{enr_id}", headers=rec_hdrs
    ).json()
    assert Decimal(fetched_enr["total_price"]) == Decimal("7500.00")

    # Cannot activate enrolment without payment (payment bypass blocked!)
    blocked_act = client.post(
        f"/api/v1/enrollments/{enr_id}/activate",
        headers=admin_hdrs,
    )
    assert blocked_act.status_code == 409

    # Generate invoice (with 18% GST: 7500 + 1350 = 8850) and pay 50% (4425)
    inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{enr_id}",
        json={"tax_rate_percent": "18.00", "is_taxable": True},
        headers=rec_hdrs,
    ).json()
    assert Decimal(inv["total_amount"]) == Decimal("8850.00")

    pay = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "4425.00",
            "payment_method": "upi",
            "idempotency_key": "enr-half-pay-1",
        },
        headers=rec_hdrs,
    )
    assert pay.status_code == 201

    # Enrolment automatically activated and granted 20 driving + 4 simulator credits!
    enr_after = client.get(
        f"/api/v1/enrollments/{enr_id}", headers=rec_hdrs
    ).json()
    assert enr_after["status"] == "active"

    # Duplicate activation rejected
    dup_act = client.post(
        f"/api/v1/enrollments/{enr_id}/activate", headers=admin_hdrs
    )
    assert dup_act.status_code == 409

    credits = client.get(
        f"/api/v1/enrollments/{enr_id}/credits", headers=rec_hdrs
    ).json()
    by_type = {c["component_type"]: c for c in credits}
    assert by_type["driving_lesson"]["balance"] == 20
    assert by_type["simulator_session"]["balance"] == 4

    # Negative credit adjustment blocked
    comp_id = by_type["driving_lesson"]["component_id"]
    neg_adj = client.post(
        f"/api/v1/enrollments/{enr_id}/credits/adjust",
        json={
            "enrollment_component_id": comp_id,
            "delta": -25,
            "reason": "manual_adjustment",
            "notes": "Should fail negative",
        },
        headers=admin_hdrs,
    )
    assert neg_adj.status_code == 409

    # Extra lessons purchase does NOT grant credits before payment
    extra = client.post(
        f"/api/v1/enrollments/{enr_id}/extra-lessons",
        json={"quantity": 2},
        headers=rec_hdrs,
    ).json()
    assert extra["status"] == "pending_payment"
    credits_before_extra_pay = client.get(
        f"/api/v1/enrollments/{enr_id}/credits", headers=rec_hdrs
    ).json()
    assert (
        {c["component_type"]: c for c in credits_before_extra_pay}["driving_lesson"][
            "balance"
        ]
        == 20
    )

    # Generate invoice and pay in full -> extra credits granted!
    ext_inv = client.post(
        f"/api/v1/finance/invoices/from-extra-lesson/{extra['id']}",
        json={"tax_rate_percent": "18.00"},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/finance/invoices/{ext_inv['id']}/payments",
        json={
            "amount": ext_inv["total_amount"],
            "payment_method": "card",
            "idempotency_key": "extra-pay-1",
        },
        headers=rec_hdrs,
    )
    credits_after_extra_pay = client.get(
        f"/api/v1/enrollments/{enr_id}/credits", headers=rec_hdrs
    ).json()
    assert (
        {c["component_type"]: c for c in credits_after_extra_pay}["driving_lesson"][
            "balance"
        ]
        == 22
    )
