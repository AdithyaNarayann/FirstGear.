from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.cli.seed_data import seed_reference_and_demo_data
from app.core.rate_limit import login_rate_limiter
from app.core.security import hash_password
from app.core.timezone import business_today
from app.db.session import SessionLocal
from app.main import app
from app.modules.admissions.models import Lead
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Student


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
        parent_user = _ensure_user(
            db,
            email="parent@firstgear.com",
            password="Parent@12345",
            full_name="Sanjay Kulkarni",
            phone="9822400099",
            role=UserRole.PARENT,
        )

        student_user_id = student_user.id
        parent_user_id = parent_user.id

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

        # Link Aarav student account + Sanjay Parent Guardian (can_view_progress=True)
        client.post(
            f"/api/v1/students/{aarav['id']}/account",
            json={"user_id": student_user_id},
            headers=admin_hdrs,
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
            json={"signer_name": "Aarav Kulkarni", "accepted_terms": True},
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

        # 6. Fleet Fuel Log, Vehicle Expense & Insurance/Service Alert
        client.post(
            f"/api/v1/fleet/vehicles/{car1['id']}/fuel",
            json={
                "logged_at": _ist_iso(today - timedelta(days=1), 8),
                "liters": "24.50",
                "cost": "2580.00",
                "odometer_km": 24820,
                "vendor_name": "IndianOil Kothrud",
            },
            headers=rec_hdrs,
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

        # 7. Process Outbox Reminders so sent activity shows in UI
        client.post("/api/v1/notifications/scan-reminders", headers=rec_hdrs)
        client.post("/api/v1/notifications/process-due", headers=rec_hdrs)

    print("Rich operational demo data seeded successfully across all modules!")


if __name__ == "__main__":
    seed_demo_operations()
