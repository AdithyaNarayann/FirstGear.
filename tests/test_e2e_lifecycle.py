from decimal import Decimal

from tests.conftest import auth_headers


def test_complete_29_step_learner_lifecycle_e2e(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Setup fleet & instructors (female instructor for Car Learner)
    inst_resp = client.post(
        "/api/v1/instructors/",
        json={
            "email": "e2e_inst@firstgear.com",
            "password": "Password@123",
            "full_name": "Sneha Gokhale",
            "phone": "9822550001",
            "gender": "female",
            "licence_number": "MH12-E2E-1",
            "licence_expiry": "2033-01-01",
            "experience_years": 9,
            "joining_date": "2021-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "400.00",
            "vehicle_categories": ["dual_control_car", "simulator"],
        },
        headers=admin_hdrs,
    ).json()
    for dow in range(7):
        client.post(
            "/api/v1/scheduling/shifts",
            json={
                "instructor_id": inst_resp["id"],
                "shift_type": "morning",
                "day_of_week": dow,
                "start_time": "06:00:00",
                "end_time": "13:00:00",
            },
            headers=rec_hdrs,
        )
    car = client.post(
        "/api/v1/fleet/vehicles",
        json={
            "registration_number": "MH12E2E001",
            "vehicle_type": "dual_control_car",
            "brand": "Maruti",
            "model": "Swift Dual",
            "transmission_type": "manual",
            "fuel_type": "petrol",
            "is_dual_control": True,
        },
        headers=admin_hdrs,
    ).json()

    # Register student & parent accounts
    student_user = client.post(
        "/api/v1/auth/register",
        json={
            "email": "aditi@example.com",
            "password": "Password@123",
            "full_name": "Aditi Kulkarni",
            "role": "student",
        },
    ).json()
    parent_user = client.post(
        "/api/v1/auth/register",
        json={
            "email": "sanjay.kulkarni@example.com",
            "password": "Password@123",
            "full_name": "Sanjay Kulkarni",
            "role": "parent",
        },
    ).json()

    # 1. Receptionist creates an enquiry
    lead = client.post(
        "/api/v1/enquiries/",
        json={
            "full_name": "Aditi Kulkarni",
            "phone": "9822990011",
            "email": "aditi@example.com",
            "date_of_birth": "2001-09-12",
            "source": "phone",
            "vehicle_interest": "car",
            "has_learner_license": False,
            "requested_trial": True,
            "pickup_address": "Shivajinagar, Pune",
            "preferred_schedule": "Morning 7 AM",
        },
        headers=rec_hdrs,
    )
    assert lead.status_code == 201
    lead_id = lead.json()["id"]

    # 2. Schedule trial lesson
    trial = client.post(
        f"/api/v1/enquiries/{lead_id}/trial-lesson",
        json={
            "start_time": "2027-01-05T07:00:00+05:30",
            "duration_minutes": 30,
            "preferred_instructor_gender": "female",
        },
        headers=rec_hdrs,
    )
    assert trial.status_code == 201

    # 3. Complete trial
    assert (
        client.post(
            f"/api/v1/enquiries/{lead_id}/trial-result",
            json={"result": "passed", "notes": "Ready to enrol"},
            headers=rec_hdrs,
        ).status_code
        == 200
    )

    # 4. Convert enquiry into student + link student & parent accounts
    student = client.post(
        f"/api/v1/enquiries/{lead_id}/convert",
        json={
            "address": "Shivajinagar, Pune",
            "requires_pickup": True,
            "preferred_instructor_gender": "female",
        },
        headers=rec_hdrs,
    ).json()
    student_id = student["id"]

    assert (
        client.post(
            f"/api/v1/students/{student_id}/account",
            json={"user_id": student_user["id"]},
            headers=admin_hdrs,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/students/{student_id}/guardians",
            json={
                "full_name": "Sanjay Kulkarni",
                "phone": "9822990000",
                "email": "sanjay.kulkarni@example.com",
                "relationship_type": "father",
                "parent_user_id": parent_user["id"],
                "is_primary": True,
                "can_view_progress": True,
            },
            headers=rec_hdrs,
        ).status_code
        == 201
    )

    student_hdrs = auth_headers(client, "aditi@example.com", "Password@123")
    parent_hdrs = auth_headers(
        client, "sanjay.kulkarni@example.com", "Password@123"
    )
    inst_hdrs = auth_headers(client, "e2e_inst@firstgear.com", "Password@123")

    # 5. Upload & verify student ID document
    doc = client.post(
        "/api/v1/documents/upload",
        data={
            "owner_type": "student",
            "owner_id": str(student_id),
            "document_type": "identity_proof",
        },
        files={"file": ("aadhaar.pdf", b"%PDF-1.4 fake id bytes", "application/pdf")},
        headers=rec_hdrs,
    )
    assert doc.status_code == 201, doc.text
    doc_id = doc.json()["id"]
    assert "storage_key" not in doc.json()
    assert (
        client.patch(
            f"/api/v1/documents/{doc_id}/verify",
            json={"status": "verified"},
            headers=rec_hdrs,
        ).status_code
        == 200
    )

    # 6. Enrol in Car Learner (₹7,500) + e-sign form
    courses = client.get("/api/v1/courses/", headers=rec_hdrs).json()
    car_learner = [c for c in courses if c["code"] == "CAR_LEARNER"][0]
    enr = client.post(
        "/api/v1/enrollments/",
        json={"student_id": student_id, "course_id": car_learner["id"]},
        headers=rec_hdrs,
    ).json()
    enr_id = enr["id"]
    assert Decimal(enr["total_price"]) == Decimal("7500.00")

    terms = client.get(
        f"/api/v1/documents/enrollments/{enr_id}/terms", headers=student_hdrs
    )
    assert terms.status_code == 200
    assert terms.json()["already_signed"] is False

    import base64
    import struct
    import zlib

    def _chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack("!IIBBBBB", 64, 32, 8, 2, 0, 0, 0)
    raw_scanlines = b"".join(
        b"\x00" + bytes(((x * 7 + y * 13) % 251) for x in range(64 * 3))
        for y in range(32)
    )
    idat = zlib.compress(raw_scanlines)
    sample_png = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")
    sig_data_url = "data:image/png;base64," + base64.b64encode(sample_png).decode("ascii")

    assert (
        client.post(
            f"/api/v1/documents/enrollments/{enr_id}/e-sign",
            json={
                "signer_name": "Aditi Kulkarni",
                "accepted_terms": True,
                "terms_version": terms.json()["terms_version"],
                "signature_channel": "student_portal",
                "signature_data_url": sig_data_url,
            },
            headers=student_hdrs,
        ).status_code
        == 201
    )

    # 7. Generate invoice for ₹7,500 + 18% GST = ₹8,850
    inv = client.post(
        f"/api/v1/finance/invoices/from-enrollment/{enr_id}",
        json={"tax_rate_percent": "18.00", "is_taxable": True},
        headers=rec_hdrs,
    ).json()
    assert Decimal(inv["total_amount"]) == Decimal("8850.00")

    # 8-12. Partial payment (50% = ₹4,425) -> remaining tracked -> enrolment auto-activated -> 20 driving + 4 sim credits granted
    pay1 = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "4425.00",
            "payment_method": "upi",
            "idempotency_key": "e2e-pay-1",
        },
        headers=rec_hdrs,
    )
    assert pay1.status_code == 201
    inv_after = client.get(
        f"/api/v1/finance/invoices/{inv['id']}", headers=student_hdrs
    ).json()
    assert Decimal(inv_after["outstanding_balance"]) == Decimal("4425.00")
    assert inv_after["status"] == "partially_paid"

    enr_active = client.get(
        f"/api/v1/enrollments/{enr_id}", headers=student_hdrs
    ).json()
    assert enr_active["status"] == "active"

    credits = client.get(
        f"/api/v1/enrollments/{enr_id}/credits", headers=student_hdrs
    ).json()
    cred_map = {c["component_type"]: c for c in credits}
    assert cred_map["driving_lesson"]["balance"] == 20
    assert cred_map["simulator_session"]["balance"] == 4

    # 13. Student views available slots
    slots = client.get(
        "/api/v1/scheduling/available-slots",
        params={
            "target_date": "2027-01-10",
            "duration_minutes": 45,
            "vehicle_category": "dual_control_car",
            "gender_preference": "female",
        },
        headers=student_hdrs,
    )
    assert slots.status_code == 200
    assert len(slots.json()) > 0

    # 14-15. Student books a 45-minute lesson -> instructor + vehicle assigned
    chosen_start = slots.json()[0]["start_time"]
    booking = client.post(
        "/api/v1/scheduling/bookings",
        json={
            "enrollment_id": enr_id,
            "start_time": chosen_start,
            "pickup_required": True,
        },
        headers=student_hdrs,
    )
    assert booking.status_code == 201, booking.text
    bkg = booking.json()
    assert bkg["instructor_id"] == inst_resp["id"]
    assert bkg["vehicle_id"] == car["id"]

    # 16-18. Instructor completes lesson -> records skills -> consumes exactly 1 credit
    skills = client.get("/api/v1/lessons/skills", headers=inst_hdrs).json()
    eval_resp = client.post(
        f"/api/v1/lessons/bookings/{bkg['id']}/complete",
        json={
            "overall_rating": 4,
            "summary_notes": "Smooth first drive; practice hill start next",
            "weak_areas": "Hill start clutch biting point",
            "recommended_next_practice": "Hill start and reverse parking",
            "skills_practised": [
                {"skill_id": skills[0]["id"], "rating": 4, "weak_area_flagged": False},
                {"skill_id": skills[4]["id"], "rating": 3, "weak_area_flagged": True},
            ],
        },
        headers=inst_hdrs,
    )
    assert eval_resp.status_code == 200, eval_resp.text

    credits_after = client.get(
        f"/api/v1/enrollments/{enr_id}/credits", headers=student_hdrs
    ).json()
    assert (
        {c["component_type"]: c for c in credits_after}["driving_lesson"][
            "balance"
        ]
        == 19
    )

    # 19. Parent views authorised learner progress
    parent_progress = client.get(
        f"/api/v1/lessons/students/{student_id}/progress",
        headers=parent_hdrs,
    )
    assert parent_progress.status_code == 200
    assert parent_progress.json()["total_evaluations"] == 1

    # 20-21. Student takes road-signs practice test (verify answers hidden before submit!)
    attempt_start = client.post(
        "/api/v1/assessments/attempts",
        json={"question_count": 5, "pass_percentage": "60.00"},
        headers=student_hdrs,
    )
    assert attempt_start.status_code == 201
    attempt_data = attempt_start.json()
    for q in attempt_data["questions"]:
        assert "correct_option" not in q
        assert "explanation" not in q

    # Admin fetches correct options in bank purely for test assertion setup
    admin_qs = {
        q["id"]: q["correct_option"]
        for q in client.get("/api/v1/assessments/questions", headers=admin_hdrs).json()
    }
    answers = [
        {"question_id": q["id"], "selected_option": admin_qs[q["id"]]}
        for q in attempt_data["questions"]
    ]
    submitted = client.post(
        f"/api/v1/assessments/attempts/{attempt_data['attempt_id']}/submit",
        json={"answers": answers},
        headers=student_hdrs,
    )
    assert submitted.status_code == 200
    assert submitted.json()["passed"] is True
    assert Decimal(submitted.json()["score_percentage"]) == Decimal("100.00")

    readiness = client.get(
        f"/api/v1/assessments/students/{student_id}/readiness",
        headers=student_hdrs,
    ).json()
    assert readiness["is_ready_for_driving_test"] is True

    # 22-27. Record LL -> eligibility -> RTO test (auto-selects practised car!) -> fail -> extra lesson -> retest -> pass -> final DL
    lcase = client.post(
        "/api/v1/licensing/cases",
        json={
            "student_id": student_id,
            "enrollment_id": enr_id,
            "rto_office": "MH12 Pune RTO",
            "vehicle_class": "LMV",
        },
        headers=rec_hdrs,
    ).json()
    ll_rec = client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/learners-licence",
        json={
            "ll_number": "MH12-LL-E2E-1",
            "ll_issue_date": "2027-01-12",
        },
        headers=rec_hdrs,
    ).json()
    assert ll_rec["dl_eligibility_date"] == "2027-02-11"
    assert ll_rec["ll_expiry_date"] == "2027-07-12"

    # Pay remaining invoice balance before test
    pay2 = client.post(
        f"/api/v1/finance/invoices/{inv['id']}/payments",
        json={
            "amount": "4425.00",
            "payment_method": "card",
            "idempotency_key": "e2e-pay-2",
        },
        headers=rec_hdrs,
    )
    assert pay2.status_code == 201

    # Book RTO test on Feb 20 (uses practised car MH12E2E001 automatically)
    rto_t1 = client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/rto-tests",
        json={"test_date": "2027-02-20T10:00:00+05:30"},
        headers=rec_hdrs,
    ).json()
    assert rto_t1["practised_vehicle_id"] == car["id"]
    assert rto_t1["assigned_vehicle_id"] == car["id"]

    # Fail attempt 1 -> extra lesson purchase & pay -> retest -> pass!
    client.post(
        f"/api/v1/licensing/rto-tests/{rto_t1['id']}/result",
        json={"outcome": "failed", "failure_reason": "Parallel parking touch", "retest_wait_days": 7},
        headers=rec_hdrs,
    )
    extra = client.post(
        f"/api/v1/enrollments/{enr_id}/extra-lessons",
        json={"quantity": 1},
        headers=rec_hdrs,
    ).json()
    ext_inv = client.post(
        f"/api/v1/finance/invoices/from-extra-lesson/{extra['id']}",
        json={"tax_rate_percent": "18.00"},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/finance/invoices/{ext_inv['id']}/payments",
        json={"amount": ext_inv["total_amount"], "payment_method": "cash"},
        headers=rec_hdrs,
    )

    rto_t2 = client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/rto-tests",
        json={"test_date": "2027-03-02T10:00:00+05:30"},
        headers=rec_hdrs,
    ).json()
    client.post(
        f"/api/v1/licensing/rto-tests/{rto_t2['id']}/result",
        json={"outcome": "passed"},
        headers=rec_hdrs,
    )
    final_dl = client.post(
        f"/api/v1/licensing/cases/{lcase['id']}/driving-licence",
        json={"dl_number": "MH12-DL-E2E-1", "dl_issue_date": "2027-03-05"},
        headers=rec_hdrs,
    )
    assert final_dl.status_code == 200
    assert final_dl.json()["stage"] == "dl_issued"

    # 28. Submit created review request
    reviews = client.get("/api/v1/lessons/reviews", headers=student_hdrs).json()
    assert len(reviews) == 1
    rev_sub = client.post(
        f"/api/v1/lessons/reviews/{reviews[0]['id']}/submit",
        json={"rating": 5, "comment": "Fantastic instruction from Sneha ma'am!"},
        headers=student_hdrs,
    )
    assert rev_sub.status_code == 200
    assert rev_sub.json()["status"] == "submitted"

    # Complete enrolment and verify student unified history
    assert (
        client.post(
            f"/api/v1/enrollments/{enr_id}/complete", headers=rec_hdrs
        ).status_code
        == 200
    )
    history = client.get(
        f"/api/v1/students/{student_id}/history", headers=student_hdrs
    )
    assert history.status_code == 200
    assert len(history.json()["invoices"]) == 2
    assert len(history.json()["payments"]) == 3

    # 29. Owner analytics dashboard reflects complete financials and operations
    dash = client.get("/api/v1/analytics/dashboard", headers=admin_hdrs).json()
    assert dash["enquiries"]["converted_in_period"] == 1
    assert Decimal(dash["financials"]["outstanding_receivables_total"]) == Decimal("0.00")
    assert Decimal(dash["financials"]["net_cash_collected_in_period"]) == Decimal("9381.00")
    assert Decimal(dash["financials"]["extra_lesson_revenue_billed"]) == Decimal("450.00")
    assert dash["licensing"]["total_completed_rto_tests"] == 2
    assert dash["licensing"]["first_attempt_pass_rate_percent"] == 0.0
