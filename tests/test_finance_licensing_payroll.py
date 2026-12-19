from datetime import date
from decimal import Decimal

from tests.conftest import auth_headers


def test_finance_gst_idempotency_refunds_and_reconciliation(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Finance Learner",
            "phone": "9822334455",
            "email": "fin@test.com",
            "date_of_birth": "1999-04-05",
        },
        headers=rec_hdrs,
    ).json()

    # Invoice with taxable school fee + non-taxable govt RTO fee kept separate
    inv_resp = client.post(
        "/api/v1/finance/invoices",
        json={
            "student_id": student["id"],
            "line_items": [
                {
                    "category": "course_fee",
                    "description": "Car + Licence School Fee",
                    "quantity": 1,
                    "unit_price": "9500.00",
                    "is_govt_fee": False,
                    "is_taxable": True,
                    "tax_rate_percent": "18.00",
                },
                {
                    "category": "govt_rto_fee",
                    "description": "Government RTO LL & DL Fee",
                    "quantity": 1,
                    "unit_price": "1000.00",
                    "is_govt_fee": True,
                    "is_taxable": False,
                },
            ],
        },
        headers=rec_hdrs,
    )
    assert inv_resp.status_code == 201, inv_resp.text
    inv = inv_resp.json()
    assert Decimal(inv["subtotal_amount"]) == Decimal("9500.00")
    assert Decimal(inv["tax_amount"]) == Decimal("1710.00")
    assert Decimal(inv["govt_fee_amount"]) == Decimal("1000.00")
    assert Decimal(inv["total_amount"]) == Decimal("12210.00")
    assert Decimal(inv["outstanding_balance"]) == Decimal("12210.00")

    # Partial payment
    p1 = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "6000.00",
            "payment_method": "upi",
            "idempotency_key": "pay-key-1",
        },
        headers=rec_hdrs,
    )
    assert p1.status_code == 201

    # Retried duplicate payment with same idempotency key -> returns existing payment, no double charge!
    p1_retry = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "6000.00",
            "payment_method": "upi",
            "idempotency_key": "pay-key-1",
        },
        headers=rec_hdrs,
    )
    assert p1_retry.status_code == 201
    assert p1_retry.json()["id"] == p1.json()["id"]

    inv_mid = client.get(
        f"/api/v1/finance/invoices/{inv['id']}", headers=rec_hdrs
    ).json()
    assert inv_mid["status"] == "partially_paid"
    assert Decimal(inv_mid["outstanding_balance"]) == Decimal("6210.00")

    # Overpayment rejected
    overpay = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={"amount": "7000.00", "payment_method": "cash"},
        headers=rec_hdrs,
    )
    assert overpay.status_code == 400

    # Remaining payment -> invoice paid in full
    p2 = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "6210.00",
            "payment_method": "card",
            "idempotency_key": "pay-key-2",
        },
        headers=rec_hdrs,
    )
    assert p2.status_code == 201

    inv_paid = client.get(
        f"/api/v1/finance/invoices/{inv['id']}", headers=rec_hdrs
    ).json()
    assert inv_paid["status"] == "paid"
    assert Decimal(inv_paid["outstanding_balance"]) == Decimal("0.00")

    # Partial refund
    ref = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/refunds",
        json={
            "amount": "1000.00",
            "payment_id": p2.json()["id"],
            "refund_method": "bank_transfer",
            "reason": "Cancelled test fee",
            "idempotency_key": "ref-key-1",
        },
        headers=admin_hdrs,
    )
    assert ref.status_code == 201

    recon = client.get("/api/v1/finance/reconciliation", headers=admin_hdrs).json()
    assert recon["ledger_balances_match"] is True
    assert Decimal(recon["total_payments_collected"]) == Decimal("12210.00")
    assert Decimal(recon["total_refunds"]) == Decimal("1000.00")
    assert Decimal(recon["net_collected"]) == Decimal("11210.00")


def test_licensing_30_day_rule_6_month_expiry_and_retest(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Licence Candidate",
            "phone": "9822998877",
            "date_of_birth": "1997-08-20",
        },
        headers=rec_hdrs,
    ).json()

    case = client.post(
        "/api/v1/licensing/cases",
        json={"student_id": student["id"], "rto_office": "MH12 Pune", "vehicle_class": "LMV"},
        headers=rec_hdrs,
    ).json()

    # Cannot book RTO test before LL is issued
    no_ll_book = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-02-01T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    )
    assert no_ll_book.status_code == 409

    ll_issue = date(2027, 1, 1)
    rec_ll = client.post(
        f"/api/v1/licensing/cases/{case['id']}/learners-licence",
        json={
            "ll_number": "MH12-LL-2027-001",
            "ll_issue_date": ll_issue.isoformat(),
        },
        headers=rec_hdrs,
    ).json()
    assert rec_ll["dl_eligibility_date"] == "2027-01-31"  # +30 days
    assert rec_ll["ll_expiry_date"] == "2027-07-01"       # +6 months

    # Reject booking inside 30-day wait (e.g. Jan 25)
    too_early = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-01-25T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    )
    assert too_early.status_code == 400

    # Reject booking after 6-month expiry (e.g. Jul 10)
    too_late = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-07-10T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    )
    assert too_late.status_code == 400

    # Valid booking on Feb 15
    t1 = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-02-15T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    )
    assert t1.status_code == 201
    t1_id = t1.json()["id"]

    # Record FAILED result -> sets retest eligibility +7 days
    fail = client.post(
        f"/api/v1/licensing/rto-tests/{t1_id}/result",
        json={
            "outcome": "failed",
            "failure_reason": "Stalled on hill slope",
            "retest_wait_days": 7,
        },
        headers=rec_hdrs,
    )
    assert fail.status_code == 200
    assert fail.json()["retest_eligible_from"] == "2027-02-22"

    # Retest before Feb 22 rejected
    early_retest = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-02-18T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    )
    assert early_retest.status_code == 400

    # Valid retest on Feb 25 -> PASSED -> creates review request & enables DL recording
    t2 = client.post(
        f"/api/v1/licensing/cases/{case['id']}/rto-tests",
        json={
            "test_date": "2027-02-25T10:00:00+05:30",
            "require_school_vehicle": False,
        },
        headers=rec_hdrs,
    ).json()
    pass_res = client.post(
        f"/api/v1/licensing/rto-tests/{t2['id']}/result",
        json={"outcome": "passed"},
        headers=rec_hdrs,
    )
    assert pass_res.status_code == 200

    dl = client.post(
        f"/api/v1/licensing/cases/{case['id']}/driving-licence",
        json={"dl_number": "MH12-DL-2027-999", "dl_issue_date": "2027-03-01"},
        headers=rec_hdrs,
    )
    assert dl.status_code == 200
    assert dl.json()["stage"] == "dl_issued"


def test_payroll_fine_attribution_and_notifications_outbox(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    inst = client.post(
        "/api/v1/instructors/",
        json={
            "email": "pay_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Prakash Joshi",
            "phone": "9810005555",
            "gender": "male",
            "licence_number": "MH12-PAY1",
            "licence_expiry": "2032-01-01",
            "experience_years": 7,
            "joining_date": "2022-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "400.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()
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
    veh = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12FINE7",
            "vehicle_type": "dual_control_car",
            "brand": "Tata",
            "model": "Tiago",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    student = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Fine & Payroll Student",
            "phone": "9810006666",
            "date_of_birth": "1998-01-01",
        },
        headers=rec_hdrs,
    ).json()
    car_course = [
        c for c in client.get("/api/v1/courses/", headers=rec_hdrs).json() if c["code"] == "CAR_LEARNER"
    ][0]
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student["id"], "course_id": car_course["id"]},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/enrollments/{enr['id']}/activate",
        json={"override_payment_check": True, "override_reason": "Test"},
        headers=admin_hdrs,
    )

    # Book 45-min lesson at 08:00-08:45 IST on 2027-04-01
    bkg = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr["id"],
            "start_time": "2027-04-01T08:00:00+05:30",
            "instructor_id": inst["id"],
            "vehicle_id": veh["id"],
        },
        headers=rec_hdrs,
    ).json()

    # Complete lesson -> rating & skill record
    skills = client.get("/api/v1/lessons/skills", headers=rec_hdrs).json()
    client.post(
        f"/api/v1/lessons/bookings/{bkg['id']}/complete",
        json={
            "overall_rating": 4,
            "summary_notes": "Good control",
            "skills_practised": [{"skill_id": skills[0]["id"], "rating": 4}],
        },
        headers=rec_hdrs,
    )

    # Record traffic fine at 08:20 IST -> auto-attributed to inst & student!
    fine = client.post(
        f"/api/v1/fleet/vehicles/{veh['id']}/fines",
        json={
            "violation_at": "2027-04-01T08:20:00+05:30",
            "challan_number": "CH-MH12-9911",
            "violation_type": "Red light jump",
            "amount": "1000.00",
            "status": "paid",
        },
        headers=rec_hdrs,
    ).json()
    assert fine["attributed_lesson_id"] == bkg["id"]
    assert fine["attributed_instructor_id"] == inst["id"]
    assert fine["attributed_student_id"] == student["id"]

    # Generate payroll for April 1..30: 45 mins @ 400/hr = 300.00
    pay = client.post(
        "/api/v1/payroll/generate",
        json={
            "instructor_id": inst["id"],
            "period_start": "2027-04-01",
            "period_end": "2027-04-30",
        },
        headers=admin_hdrs,
    )
    assert pay.status_code == 201, pay.text
    assert pay.json()["completed_lessons_count"] == 1
    assert Decimal(pay.json()["gross_amount"]) == Decimal("300.00")

    # Duplicate payroll for same period rejected
    dup_pay = client.post(
        "/api/v1/payroll/generate",
        json={
            "instructor_id": inst["id"],
            "period_start": "2027-04-01",
            "period_end": "2027-04-30",
        },
        headers=admin_hdrs,
    )
    assert dup_pay.status_code == 409

    # Process due notifications in outbox
    proc = client.post("/api/v1/notifications/process-due", headers=rec_hdrs)
    assert proc.status_code == 200
    assert proc.json()["processed"] >= 1
