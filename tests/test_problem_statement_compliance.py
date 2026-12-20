from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from app.modules.courses.models import (
    Course,
    CourseComponent,
    CourseComponentType,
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
from app.modules.notifications.models import NotificationOutbox
from app.modules.scheduling.models import LessonBooking, LessonBookingStatus, LessonSessionType
from app.modules.students.models import Student
from tests.conftest import auth_headers

IST = ZoneInfo("Asia/Kolkata")


def _provision_instructor(
    client,
    admin_hdrs,
    *,
    code: str,
    full_name: str,
    email: str,
    phone: str,
    gender: str,
    categories: list[str],
    shift_type: str = "morning",
    shift_start: str = "06:00:00",
    shift_end: str = "13:00:00",
):
    res = client.post(
        "/api/v1/instructors/",
        json={
            "employee_code": code,
            "password": "Instructor@12345",
            "full_name": full_name,
            "phone": phone,
            "email": email,
            "gender": gender,
            "licence_number": f"MH12{code}",
            "licence_expiry": "2030-12-31",
            "experience_years": 5,
            "joining_date": "2024-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "300.00",
            "vehicle_categories": categories,
        },
        headers=admin_hdrs,
    )
    assert res.status_code == 201, res.text
    inst = res.json()
    for dow in range(7):
        sres = client.post(
            "/api/v1/scheduling/shifts",
            json={
                "instructor_id": inst["id"],
                "shift_type": shift_type,
                "day_of_week": dow,
                "start_time": shift_start,
                "end_time": shift_end,
            },
            headers=admin_hdrs,
        )
        assert sres.status_code == 201, sres.text
    return inst


def _provision_vehicle(
    client,
    admin_hdrs,
    *,
    reg: str,
    vehicle_type: str,
    brand: str = "Maruti",
    model: str = "Swift",
):
    is_dc = vehicle_type == "dual_control_car"
    res = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": reg,
            "vehicle_type": vehicle_type,
            "brand": brand,
            "model": model,
            "transmission_type": "automatic" if vehicle_type == "scooter" else "manual",
            "fuel_type": "petrol",
            "is_dual_control": is_dc,
            "insurance_expiry": "2030-12-31",
            "registration_expiry": "2035-12-31",
            "puc_expiry": "2028-12-31",
            "service_due_date": "2028-06-30",
        },
        headers=admin_hdrs,
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_module1_enquiry_gender_pref_retrial_and_doc_reuse(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    woman_inst = _provision_instructor(
        client,
        admin_hdrs,
        code="INSTF1",
        full_name="Anita Female",
        email="anita.f1@firstgear.com",
        phone="9822000101",
        gender="female",
        categories=["dual_control_car", "scooter"],
    )
    _provision_instructor(
        client,
        admin_hdrs,
        code="INSTM1",
        full_name="Ramesh Male",
        email="ramesh.m1@firstgear.com",
        phone="9822000102",
        gender="male",
        categories=["dual_control_car", "scooter"],
    )
    _provision_vehicle(client, admin_hdrs, reg="MH12TR1001", vehicle_type="dual_control_car")

    # 1.1 Enquiry with WhatsApp source, woman instructor preference & home pickup
    lead_resp = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "Priya Deshmukh",
            "phone": "9823001122",
            "email": "priya.d@example.com",
            "date_of_birth": "1999-05-15",
            "source": "whatsapp",
            "vehicle_interest": "car",
            "has_learner_license": False,
            "requested_trial": True,
            "pickup_address": "Baner Road, Pune",
            "preferred_schedule": "07:00 AM",
            "preferred_instructor_gender": "female",
        },
        headers=rec_hdrs,
    )
    assert lead_resp.status_code == 201, lead_resp.text
    lead = lead_resp.json()
    assert lead["preferred_instructor_gender"] == "female"

    # 1.2 Trial 1 should automatically respect lead's woman instructor request
    trial1 = client.post(
        f"/api/v1/enquiries/{lead['id']}/trial-lesson",
        json={
            "start_time": "2027-04-10T07:30:00+05:30",
            "duration_minutes": 30,
            "pickup_required": True,
        },
        headers=rec_hdrs,
    )
    assert trial1.status_code == 201, trial1.text
    assert trial1.json()["instructor_id"] == woman_inst["id"]
    assert trial1.json()["pickup_address"] == "Baner Road, Pune"

    res1 = client.post(
        f"/api/v1/enquiries/{lead['id']}/trial-result",
        json={"result": "needs_practice", "notes": "Needs one more trial"},
        headers=rec_hdrs,
    )
    assert res1.status_code == 200

    # Follow-up trial 2 + verify preserved history
    trial2 = client.post(
        f"/api/v1/enquiries/{lead['id']}/trial-lesson",
        json={
            "start_time": "2027-04-11T07:30:00+05:30",
            "duration_minutes": 30,
        },
        headers=rec_hdrs,
    )
    assert trial2.status_code == 201, trial2.text
    res2 = client.post(
        f"/api/v1/enquiries/{lead['id']}/trial-result",
        json={"result": "passed", "notes": "Confident on steering"},
        headers=rec_hdrs,
    )
    assert res2.status_code == 200

    history_trials = client.get(
        f"/api/v1/enquiries/{lead['id']}/trial-bookings",
        headers=rec_hdrs,
    )
    assert history_trials.status_code == 200
    assert len(history_trials.json()) == 2

    # 1.3 Convert WITHOUT re-entering pickup_address / requires_pickup / gender preference
    conv = client.post(
        f"/api/v1/enquiries/{lead['id']}/convert",
        json={"address": "Baner Road, Pune"},
        headers=rec_hdrs,
    )
    assert conv.status_code == 201, conv.text
    student = conv.json()
    assert student["pickup_address"] == "Baner Road, Pune"
    assert student["requires_pickup"] is True
    assert student["preferred_instructor_gender"] == "female"

    full_hist = client.get(
        f"/api/v1/students/{student['id']}/history",
        headers=rec_hdrs,
    )
    assert full_hist.status_code == 200
    assert full_hist.json()["source_enquiry"]["id"] == lead["id"]
    assert len(full_hist.json()["lessons"]) == 2

    # 1.4 Document reuse prevention when valid verified document already exists
    up1 = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student["id"]),
            "document_type": "identity_proof",
        },
        files={"file": ("aadhaar.pdf", b"%PDF-1.4\n1 0 obj", "application/pdf")},
        headers=rec_hdrs,
    )
    assert up1.status_code == 201, up1.text
    doc_id = up1.json()["id"]

    ver = client.patch(
        f"/api/v1/documents/{doc_id}/verify",
        json={"status": "verified"},
        headers=rec_hdrs,
    )
    assert ver.status_code == 200

    kyc = client.get(
        f"/api/v1/documents/students/{student['id']}/kyc-status",
        headers=rec_hdrs,
    )
    assert kyc.status_code == 200
    id_slot = next(
        s for s in kyc.json()["slots"] if s["document_type"] == "identity_proof"
    )
    assert id_slot["status"] == "valid"
    assert id_slot["needs_collection"] is False

    # Re-uploading without replace_existing should be rejected cleanly (avoid asking twice)
    dup_up = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student["id"]),
            "document_type": "identity_proof",
        },
        files={"file": ("aadhaar2.pdf", b"%PDF-1.4\n2 0 obj", "application/pdf")},
        headers=rec_hdrs,
    )
    assert dup_up.status_code == 409

    # Explicit replacement succeeds
    rep_up = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student["id"]),
            "document_type": "identity_proof",
            "replace_existing": "true",
        },
        files={"file": ("aadhaar_new.pdf", b"%PDF-1.4\n3 0 obj", "application/pdf")},
        headers=rec_hdrs,
    )
    assert rep_up.status_code == 201


def test_module2_four_packages_configurable_extra_price_and_post_completion(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    _provision_instructor(
        client,
        admin_hdrs,
        code="INSTC2",
        full_name="Suresh Coach",
        email="suresh.c2@firstgear.com",
        phone="9822000201",
        gender="male",
        categories=["dual_control_car", "scooter"],
    )
    _provision_vehicle(client, admin_hdrs, reg="MH12SC2001", vehicle_type="scooter", brand="Honda", model="Activa")

    courses = client.get("/api/v1/courses/", headers=rec_hdrs).json()
    by_code = {c["code"]: c for c in courses}
    assert Decimal(by_code["TWO_WHEELER"]["price"]) == Decimal("3500.00")
    assert Decimal(by_code["CAR_LEARNER"]["price"]) == Decimal("7500.00")
    assert Decimal(by_code["CAR_LICENCE"]["price"]) == Decimal("10500.00")
    assert Decimal(by_code["CAR_LICENCE"]["included_govt_fee_amount"]) == Decimal("1000.00")
    assert Decimal(by_code["REFRESHER"]["price"]) == Decimal("700.00")

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Kiran Learner",
            "phone": "9811002233",
            "date_of_birth": "1996-03-10",
            "has_learner_license": True,
        },
        headers=rec_hdrs,
    ).json()

    enr_ids = {}
    for code in ("TWO_WHEELER", "CAR_LEARNER", "CAR_LICENCE", "REFRESHER"):
        r = client.post(
            "/api/v1/enrollments/",
            json={"student_id": student["id"], "course_id": by_code[code]["id"]},
            headers=rec_hdrs,
        )
        assert r.status_code == 201, r.text
        enr_ids[code] = r.json()

    assert Decimal(enr_ids["TWO_WHEELER"]["total_price"]) == Decimal("3500.00")
    assert Decimal(enr_ids["CAR_LEARNER"]["total_price"]) == Decimal("7500.00")
    assert Decimal(enr_ids["CAR_LICENCE"]["total_price"]) == Decimal("10500.00")
    assert Decimal(enr_ids["REFRESHER"]["total_price"]) == Decimal("700.00")

    # Activate & complete TWO_WHEELER enrolment
    tw_id = enr_ids["TWO_WHEELER"]["id"]
    inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{tw_id}",
        json={"is_taxable": True},
        headers=rec_hdrs,
    ).json()
    pay = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={"amount": inv["total_amount"], "payment_method": "upi"},
        headers=rec_hdrs,
    )
    assert pay.status_code == 201

    comp = client.post(
        f"/api/v1/enrollments/{tw_id}/complete",
        headers=rec_hdrs,
    )
    assert comp.status_code == 200
    assert comp.json()["status"] == "completed"

    # Admin updates school-configurable extra lesson price from ₹450 -> ₹525
    cfg = client.patch(
        "/api/v1/settings/school",
        json={"extra_lesson_price": "525.00"},
        headers=admin_hdrs,
    )
    assert cfg.status_code == 200, cfg.text
    assert Decimal(cfg.json()["extra_lesson_price"]) == Decimal("525.00")

    # Purchase 1 extra lesson AFTER course completion using the new ₹525 price
    ex = client.post(
        f"/api/v1/enrollments/{tw_id}/extra-lessons",
        json={"quantity": 1},
        headers=rec_hdrs,
    )
    assert ex.status_code == 201, ex.text
    assert Decimal(ex.json()["unit_price"]) == Decimal("525.00")
    assert Decimal(ex.json()["total_price"]) == Decimal("525.00")

    ex_inv = client.post(
        f"/api/v1/finance/invoices/from-extra-lesson/{ex.json()['id']}",
        json={"is_taxable": True},
        headers=rec_hdrs,
    ).json()
    ex_pay = client.post(
        f"/api/v1/finance/invoices/{ex_inv['id']}/payments",
        json={"amount": ex_inv["total_amount"], "payment_method": "cash"},
        headers=rec_hdrs,
    )
    assert ex_pay.status_code == 201

    # Can now book an extra driving lesson on the completed enrolment!
    bkg = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": tw_id,
            "start_time": "2027-04-12T07:00:00+05:30",
        },
        headers=rec_hdrs,
    )
    assert bkg.status_code == 201, bkg.text


def test_module3_instructor_notifications_and_date_filtered_bookings(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst1 = _provision_instructor(
        client,
        admin_hdrs,
        code="INSTN1",
        full_name="Meena Notif",
        email="meena.n1@firstgear.com",
        phone="9822000301",
        gender="female",
        categories=["dual_control_car"],
    )
    inst2 = _provision_instructor(
        client,
        admin_hdrs,
        code="INSTN2",
        full_name="Vikram Notif",
        email="vikram.n2@firstgear.com",
        phone="9822000302",
        gender="male",
        categories=["dual_control_car"],
    )
    v1 = _provision_vehicle(client, admin_hdrs, reg="MH12NF3001", vehicle_type="dual_control_car")
    _provision_vehicle(client, admin_hdrs, reg="MH12NF3002", vehicle_type="dual_control_car")

    courses = client.get("/api/v1/courses/", headers=rec_hdrs).json()
    car_course = next(c for c in courses if c["code"] == "CAR_LEARNER")
    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Nikhil Sched",
            "phone": "9811003344",
            "date_of_birth": "1997-07-20",
            "requires_pickup": True,
            "pickup_address": "Aundh, Pune",
        },
        headers=rec_hdrs,
    ).json()
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student["id"], "course_id": car_course["id"]},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/enrollments/{enr['id']}/activate",
        json={"override_payment_check": True, "override_reason": "test"},
        headers=admin_hdrs,
    )

    b1 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr["id"],
            "start_time": "2027-05-02T07:00:00+05:30",
            "instructor_id": inst1["id"],
            "vehicle_id": v1["id"],
        },
        headers=rec_hdrs,
    ).json()
    assert b1["pickup_address"] == "Aundh, Pune"

    b2 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr["id"],
            "start_time": "2027-05-03T07:00:00+05:30",
            "instructor_id": inst1["id"],
            "vehicle_id": v1["id"],
        },
        headers=rec_hdrs,
    ).json()

    # Date filtering returns exact IST calendar day
    day1 = client.get(
        "/api/v1/scheduling/bookings?date=2027-05-02",
        headers=rec_hdrs,
    )
    assert day1.status_code == 200
    assert [x["id"] for x in day1.json()["items"]] == [b1["id"]]

    # Reassign b1 from inst1 -> inst2, then reschedule, then breakdown, then cancel b2
    rs = client.post(
        f"/api/v1/scheduling/bookings/{b1['id']}/reassign",
        json={"instructor_id": inst2["id"], "notes": "Swap instructor"},
        headers=rec_hdrs,
    )
    assert rs.status_code == 200, rs.text

    resc = client.patch(
        f"/api/v1/scheduling/bookings/{b1['id']}/reschedule",
        json={"new_start_time": "2027-05-02T09:00:00+05:30"},
        headers=rec_hdrs,
    )
    assert resc.status_code == 200, resc.text

    brk = client.post(
        f"/api/v1/fleet/vehicles/{v1['id']}/breakdown",
        json={"description": "Battery dead before morning lessons"},
        headers=rec_hdrs,
    )
    assert brk.status_code == 200, brk.text

    cn = client.post(
        f"/api/v1/scheduling/bookings/{b2['id']}/cancel",
        json={"reason": "Student sick"},
        headers=rec_hdrs,
    )
    assert cn.status_code == 200

    db = TestSessionLocal()
    try:
        events = [
            row.event_type
            for row in db.query(NotificationOutbox).all()
        ]
        assert "booking_confirmation_instructor" in events
        assert "booking_reassigned_instructor" in events
        assert "booking_unassigned_instructor" in events
        assert "booking_rescheduled_instructor" in events
        assert "vehicle_breakdown_reassigned_instructor" in events
        assert "booking_cancelled_instructor" in events
    finally:
        db.close()


def test_module4_multi_instructor_progress_and_readiness_cohort(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst_a = _provision_instructor(
        client,
        admin_hdrs,
        code="INSTP1",
        full_name="Instructor Alpha",
        email="alpha@firstgear.com",
        phone="9822000401",
        gender="female",
        categories=["dual_control_car"],
    )
    inst_b = _provision_instructor(
        client,
        admin_hdrs,
        code="INSTP2",
        full_name="Instructor Beta",
        email="beta@firstgear.com",
        phone="9822000402",
        gender="male",
        categories=["dual_control_car"],
    )
    _provision_vehicle(client, admin_hdrs, reg="MH12PR4001", vehicle_type="dual_control_car")

    # Create student & parent with view_progress permission
    st_res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "learner.p@example.com",
            "password": "StudentPass@123",
            "full_name": "Rhea Progress",
            "role": "student",
        },
    )
    assert st_res.status_code == 201
    st_user = st_res.json()

    par_res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "parent.p@example.com",
            "password": "ParentPass@123",
            "full_name": "Parent Progress",
            "role": "parent",
        },
    )
    assert par_res.status_code == 201
    par_user = par_res.json()

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Rhea Progress",
            "phone": "9811004455",
            "email": "learner.p@example.com",
            "date_of_birth": "1999-01-01",
        },
        headers=rec_hdrs,
    ).json()
    lnk = client.post(
        f"/api/v1/students/{student['id']}/account",
        json={"user_id": st_user["id"]},
        headers=rec_hdrs,
    )
    assert lnk.status_code == 200, lnk.text
    client.post(
        f"/api/v1/students/{student['id']}/guardians",
        json={
            "user_id": par_user["id"],
            "full_name": "Parent Progress",
            "phone": "9811004400",
            "email": "parent.p@example.com",
            "relationship_type": "mother",
            "can_view_progress": True,
        },
        headers=rec_hdrs,
    )

    courses = client.get("/api/v1/courses/", headers=rec_hdrs).json()
    car_c = next(c for c in courses if c["code"] == "CAR_LEARNER")
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student["id"], "course_id": car_c["id"]},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/enrollments/{enr['id']}/activate",
        json={"override_payment_check": True, "override_reason": "test"},
        headers=admin_hdrs,
    )

    skills = client.get("/api/v1/lessons/skills", headers=rec_hdrs).json()
    clutch_id = skills[0]["id"]

    # Instructor A teaches lesson 1 (rating 2)
    b1 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr["id"],
            "start_time": "2027-06-01T07:00:00+05:30",
            "instructor_id": inst_a["id"],
        },
        headers=rec_hdrs,
    ).json()
    c1 = client.post(
        f"/api/v1/lessons/bookings/{b1['id']}/complete",
        json={
            "overall_rating": 3,
            "summary_notes": "Clutch needs practice",
            "skills_practised": [{"skill_id": clutch_id, "rating": 2, "weak_area_flagged": True}],
        },
        headers=rec_hdrs,
    )
    assert c1.status_code == 200

    # Instructor B teaches lesson 2 (rating 5)
    b2 = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr["id"],
            "start_time": "2027-06-02T07:00:00+05:30",
            "instructor_id": inst_b["id"],
        },
        headers=rec_hdrs,
    ).json()
    c2 = client.post(
        f"/api/v1/lessons/bookings/{b2['id']}/complete",
        json={
            "overall_rating": 5,
            "summary_notes": "Great improvement",
            "skills_practised": [{"skill_id": clutch_id, "rating": 5, "weak_area_flagged": False}],
        },
        headers=rec_hdrs,
    )
    assert c2.status_code == 200

    # Linked Parent views multi-instructor progress report
    par_hdrs = auth_headers(client, "parent.p@example.com", "ParentPass@123")
    rep = client.get(
        f"/api/v1/lessons/students/{student['id']}/progress",
        headers=par_hdrs,
    )
    assert rep.status_code == 200
    body = rep.json()
    assert body["total_evaluations"] == 2
    inst_names = {e["instructor_name"] for e in body["evaluations"]}
    assert inst_names == {"Instructor Alpha", "Instructor Beta"}
    skill_entry = body["skill_summary"][0]
    assert skill_entry["first_rating"] == 2
    assert skill_entry["latest_rating"] == 5
    assert skill_entry["improvement_delta"] == 3

    # Theory practice test & School-wide Readiness Cohort
    st_hdrs = auth_headers(client, "learner.p@example.com", "StudentPass@123")
    att = client.post(
        "/api/v1/assessments/attempts",
        json={"question_count": 5},
        headers=st_hdrs,
    )
    assert att.status_code == 201
    qs = att.json()["questions"]

    # Fetch answers as admin purely for test grading verification
    admin_qs = {
        q["id"]: q["correct_option"]
        for q in client.get("/api/v1/assessments/questions?active_only=true", headers=admin_hdrs).json()
    }
    sub = client.post(
        f"/api/v1/assessments/attempts/{att.json()['attempt_id']}/submit",
        json={"answers": [{"question_id": q["id"], "selected_option": admin_qs[q["id"]]} for q in qs]},
        headers=st_hdrs,
    )
    assert sub.status_code == 200
    assert sub.json()["passed"] is True

    cohort = client.get("/api/v1/assessments/readiness?ready_only=true", headers=rec_hdrs)
    assert cohort.status_code == 200
    assert any(r["student_id"] == student["id"] and r["is_ready_for_driving_test"] for r in cohort.json())

    # Authorized instructor (beta) can also inspect multi-instructor progress and readiness cohort
    beta_hdrs = auth_headers(client, "beta@firstgear.com", "Instructor@12345")
    inst_prog = client.get(
        f"/api/v1/lessons/students/{student['id']}/progress",
        headers=beta_hdrs,
    )
    assert inst_prog.status_code == 200
    assert inst_prog.json()["total_evaluations"] == 2
    inst_cohort = client.get("/api/v1/assessments/readiness", headers=beta_hdrs)
    assert inst_cohort.status_code == 200

    # Student cannot list whole school cohort
    forb = client.get("/api/v1/assessments/readiness", headers=st_hdrs)
    assert forb.status_code == 403


def test_module7_8_refresher_analytics_and_part3_120_learner_scale(client, TestSessionLocal):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Seed exact Part 3 expected capacity directly: 12 cars, 6 scooters, 10 instructors
    for idx in range(1, 11):
        _provision_instructor(
            client,
            admin_hdrs,
            code=f"SCALEI{idx:02d}",
            full_name=f"Instructor {idx:02d}",
            email=f"inst.scale{idx}@firstgear.com",
            phone=f"9822900{idx:03d}",
            gender="female" if idx <= 5 else "male",
            categories=["dual_control_car", "scooter"],
            shift_type="morning" if idx <= 5 else "evening",
            shift_start="06:00:00" if idx <= 5 else "13:00:00",
            shift_end="13:00:00" if idx <= 5 else "20:00:00",
        )
    cars = [
        _provision_vehicle(client, admin_hdrs, reg=f"MH12CAR{idx:02d}", vehicle_type="dual_control_car")
        for idx in range(1, 13)
    ]
    scooters = [
        _provision_vehicle(client, admin_hdrs, reg=f"MH12SCO{idx:02d}", vehicle_type="scooter", brand="Honda", model="Activa")
        for idx in range(1, 7)
    ]
    assert len(cars) == 12
    assert len(scooters) == 6

    # Populate 120 learners, enrolments, 65 bookings on one target day, plus Refresher invoice/payment
    db = TestSessionLocal()
    try:
        refresher_course = db.query(Course).filter(Course.code == "REFRESHER").one()
        car_course = db.query(Course).filter(Course.code == "CAR_LEARNER").one()
        car_comp = db.query(CourseComponent).filter(
            CourseComponent.course_id == car_course.id,
            CourseComponent.component_type == CourseComponentType.DRIVING_LESSON,
        ).first()

        base_day = date.today()
        inst_rows = client.get("/api/v1/instructors/?page_size=20", headers=admin_hdrs).json()["items"]

        for i in range(1, 121):
            stu = Student(
                full_name=f"Scale Learner {i:03d}",
                phone=f"9890{i:06d}",
                email=f"scale{i}@example.com",
                is_active=True,
            )
            db.add(stu)
            db.flush()

            use_refresher = i <= 10
            crs = refresher_course if use_refresher else car_course
            enr = Enrollment(
                enrollment_number=f"FG-SC-{i:04d}",
                student_id=stu.id,
                course_id=crs.id,
                course_code_snapshot=crs.code,
                course_name_snapshot=crs.name,
                unit_price_snapshot=crs.price,
                included_govt_fee_snapshot=Decimal("0.00"),
                quantity=1,
                total_price=crs.price,
                status=EnrollmentStatus.ACTIVE,
                created_by_id=1,
            )
            db.add(enr)
            db.flush()

            if use_refresher:
                inv = Invoice(
                    invoice_number=f"FG-INVSC-{i:04d}",
                    student_id=stu.id,
                    enrollment_id=enr.id,
                    subtotal_amount=Decimal("700.00"),
                    tax_amount=Decimal("126.00"),
                    govt_fee_amount=Decimal("0.00"),
                    total_amount=Decimal("826.00"),
                    paid_amount=Decimal("826.00"),
                    refunded_amount=Decimal("0.00"),
                    status=InvoiceStatus.PAID,
                    issued_at=datetime.now(timezone.utc),
                    created_by_id=1,
                )
                db.add(inv)
                db.flush()
                db.add(
                    InvoiceLineItem(
                        invoice_id=inv.id,
                        category=RevenueCategory.REFRESHER_LESSON,
                        description="Refresher 60-min Lesson",
                        quantity=1,
                        unit_price=Decimal("700.00"),
                        is_govt_fee=False,
                        is_taxable=True,
                        tax_rate_percent=Decimal("18.00"),
                        line_subtotal=Decimal("700.00"),
                        line_tax=Decimal("126.00"),
                        line_total=Decimal("826.00"),
                    )
                )
                db.add(
                    Payment(
                        receipt_number=f"FG-RCPSC-{i:04d}",
                        invoice_id=inv.id,
                        student_id=stu.id,
                        amount=Decimal("826.00"),
                        payment_method=PaymentMethod.UPI,
                        status=PaymentStatus.CONFIRMED,
                        idempotency_key=f"scale-pay-{i}",
                        paid_at=datetime.now(timezone.utc),
                        recorded_by_id=1,
                    )
                )

            # Schedule 65 distinct non-overlapping bookings on base_day + 1 (testing >50 per day)
            if i <= 65:
                inst_idx = (i - 1) % 10
                slot_idx = (i - 1) // 10
                start_hr = 6 + slot_idx if inst_idx < 5 else 13 + slot_idx
                st_ist = datetime.combine(base_day + timedelta(days=1), time(start_hr, 0), tzinfo=IST)
                st_utc = st_ist.astimezone(timezone.utc)
                en_utc = st_utc + timedelta(minutes=45)
                db.add(
                    LessonBooking(
                        booking_number=f"FG-SCB-{i:04d}",
                        is_trial=False,
                        student_id=stu.id,
                        enrollment_id=enr.id,
                        session_type=LessonSessionType.DRIVING_LESSON,
                        instructor_id=inst_rows[inst_idx]["id"],
                        vehicle_id=cars[inst_idx]["id"],
                        pickup_buffer_minutes=0,
                        effective_start_time=st_utc,
                        start_time=st_utc,
                        end_time=en_utc,
                        status=LessonBookingStatus.SCHEDULED,
                        created_by_id=1,
                    )
                )
        db.commit()
    finally:
        db.close()

    # Date-filtered booking query handles > 50 bookings on a single day cleanly
    target_str = (date.today() + timedelta(days=1)).isoformat()
    day_res = client.get(
        f"/api/v1/scheduling/bookings?date={target_str}&page_size=200",
        headers=rec_hdrs,
    )
    assert day_res.status_code == 200
    assert day_res.json()["total"] == 65
    assert len(day_res.json()["items"]) == 65

    # Analytics reconciles 120 active students, 12 cars/6 scooters, 10 instructors, and Refresher revenue
    dash = client.get("/api/v1/analytics/dashboard?period=monthly", headers=admin_hdrs)
    assert dash.status_code == 200
    body = dash.json()
    assert body["learners_and_enrolments"]["active_students"] == 120
    assert body["learners_and_enrolments"]["active_enrolments"] == 120
    assert body["utilisation"]["active_instructors"] == 10
    assert body["utilisation"]["active_vehicles"] == 18
    assert Decimal(body["financials"]["refresher_lesson_revenue_billed"]) == Decimal("7000.00")
    assert Decimal(body["financials"]["net_cash_collected_in_period"]) == Decimal("8260.00")
