"""Canonical in-memory demo dataset builder (purely isolated from PostgreSQL)."""

import base64
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
import struct
from uuid import uuid4
import zlib

from sqlalchemy import func, select

from app.cli.seed_courses import COURSES
from app.cli.seed_data import (
    DEMO_CLASSROOMS,
    DEMO_INSTRUCTORS,
    DEMO_VEHICLES,
    DRIVING_SKILLS,
    QUESTION_CATEGORIES,
    SAMPLE_QUESTIONS,
)
def _demo_signature_data_url() -> str:
    """Create a deterministic non-empty PNG canvas data URL for demo seeding."""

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
from app.core.config import settings
from app.core.context import demo_session_ctx
from app.core.security import hash_password
from app.core.timezone import business_today, ensure_utc
from app.demo.sqlite_dialect import create_demo_sqlite_db
from app.modules.admissions.models import (
    EnquirySource,
    Lead,
    LeadStatus,
    TrialResult,
    VehicleInterest,
)
from app.modules.admissions.schemas import (
    LeadCreate,
    LeadFollowUpCreate,
    TrialResultRequest,
    TrialScheduleRequest,
)
from app.modules.admissions.schemas_conversion import StudentConversionRequest
from app.modules.admissions.service import (
    add_lead_follow_up,
    convert_lead_to_student,
    create_lead_record,
    record_trial_result_for_lead,
)
from app.modules.assessments.models import Question, QuestionCategory
from app.modules.assessments.schemas import (
    AnswerInput,
    AttemptCreateRequest,
    AttemptSubmitRequest,
)
from app.modules.assessments.service import (
    start_practice_attempt,
    submit_practice_attempt,
)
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
from app.modules.courses.schemas import EnrollmentCreate
from app.modules.courses.service import (
    create_enrollment,
    get_enrollment_credit_balances,
)
from app.modules.documents.models import (
    Document,
    DocumentOwnerType,
    DocumentType,
    UploadStatus,
    VerificationStatus,
)
from app.modules.documents.schemas import DocumentVerifyRequest, ESignEnrollmentRequest
from app.modules.documents.service import record_enrollment_esign, verify_document
from app.modules.documents.storage import compute_sha256
from app.modules.finance.models import (
    Invoice,
    InvoiceLineItem,
    InvoiceStatus,
    Payment,
    PaymentMethod,
    PaymentStatus,
    RevenueCategory,
)
from app.modules.finance.schemas import EnrollmentInvoiceCreate, PaymentRecordRequest
from app.modules.finance.service import (
    create_invoice_from_enrollment,
    record_payment,
)
from app.modules.fleet.models import (
    Vehicle,
    VehicleAvailabilityStatus,
)
from app.modules.fleet.schemas import (
    FuelLogCreate,
    MaintenanceCreate,
    VehicleExpenseCreate,
    VehicleUpdate,
)
from app.modules.fleet.service import (
    create_maintenance_record,
    log_vehicle_fuel,
    record_vehicle_expense,
    update_vehicle,
)
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import (
    EmploymentStatus,
    Instructor,
    InstructorVehicleCategory,
)
from app.modules.lessons.models import DrivingSkill
from app.modules.lessons.schemas import LessonCompleteRequest, SkillRatingInput
from app.modules.lessons.service import complete_lesson_booking
from app.modules.licensing.schemas import (
    LearnersLicenceRecordRequest,
    LicenceCaseCreate,
    RTOTestBookRequest,
    RTOTestResultRequest,
)
from app.modules.licensing.service import (
    book_rto_driving_test,
    create_licence_case,
    record_learners_licence,
    record_rto_test_result,
)
from app.modules.notifications.providers import LoggingNotificationProvider
from app.modules.notifications.service import (
    process_due_notifications,
    scan_and_enqueue_reminders,
)
from app.modules.scheduling.models import Classroom, InstructorShift
from app.modules.scheduling.schemas import BookingCreate
from app.modules.scheduling.service import (
    create_lesson_booking,
    create_trial_lesson_booking,
)
from app.modules.settings.service import get_school_settings
from app.modules.students.models import (
    GenderPreference,
    Guardian,
    GuardianRelationship,
    Student,
    StudentGuardian,
    StudentLicenceStatus,
)

DEMO_ACCOUNT_EMAILS: frozenset[str] = frozenset(
    {
        "admin@firstgear.com",
        "reception@firstgear.com",
        "student@firstgear.com",
        "neha.joshi@firstgear.com",
        "parent@firstgear.com",
        "meenal.deshpande@firstgear.com",
        *[item["email"].lower() for item in DEMO_INSTRUCTORS],
    }
)


@dataclass(frozen=True)
class CanonicalDemoUser:
    id: int
    email: str
    password_hash: str
    role: UserRole
    is_active: bool
    full_name: str | None
    phone: str | None


@dataclass
class CanonicalDemoSnapshot:
    built_date: date
    sqlite_bytes: bytes
    doc_blobs: dict[str, bytes]
    users_by_email: dict[str, CanonicalDemoUser]


@dataclass
class _TemplateSeedContext:
    doc_blobs: dict[str, bytes]


def _ist_dt(d: date, hh: int, mm: int = 0) -> datetime:
    return datetime.combine(d, time(hh, mm), tzinfo=settings.business_tz)


def _seed_reference_and_users(db) -> dict[str, User]:
    pw_cache: dict[str, str] = {}

    def _pw(raw: str) -> str:
        if raw not in pw_cache:
            pw_cache[raw] = hash_password(raw)
        return pw_cache[raw]

    for item in COURSES:
        course = Course(
            code=item["code"],
            name=item["name"],
            description=item["description"],
            price=item["price"],
            included_govt_fee_amount=item.get(
                "included_govt_fee_amount", Decimal("0.00")
            ),
            currency="INR",
            pricing_model=item["pricing_model"],
            is_active=True,
        )
        db.add(course)
        db.flush()
        for comp in item["components"]:
            db.add(CourseComponent(course_id=course.id, **comp))

    for code, name, cat in DRIVING_SKILLS:
        db.add(DrivingSkill(code=code, name=name, category=cat, is_active=True))

    cat_map: dict[str, QuestionCategory] = {}
    for code, name, desc in QUESTION_CATEGORIES:
        qc = QuestionCategory(code=code, name=name, description=desc, is_active=True)
        db.add(qc)
        db.flush()
        cat_map[code] = qc

    for qdata in SAMPLE_QUESTIONS:
        db.add(
            Question(
                category_id=cat_map[qdata["category_code"]].id,
                prompt=qdata["prompt"],
                options=qdata["options"],
                correct_option=qdata["correct_option"],
                explanation=qdata["explanation"],
                difficulty=qdata["difficulty"],
                is_active=True,
            )
        )

    for cdata in DEMO_CLASSROOMS:
        db.add(Classroom(**cdata, is_active=True))

    users_spec = [
        ("admin@firstgear.com", "AdminPass@12345", "Vikram Gokhale", "9822000001", UserRole.ADMIN),
        ("reception@firstgear.com", "Reception@12345", "Meera Joshi", "9822000100", UserRole.RECEPTIONIST),
        ("student@firstgear.com", "Student@12345", "Aarav Kulkarni", "9822400001", UserRole.STUDENT),
        ("neha.joshi@firstgear.com", "Student@12345", "Neha Joshi", "9822400002", UserRole.STUDENT),
        ("parent@firstgear.com", "Parent@12345", "Sanjay Kulkarni", "9822400099", UserRole.PARENT),
        ("meenal.deshpande@firstgear.com", "Parent@12345", "Meenal Deshpande", "9822400088", UserRole.PARENT),
    ]
    users_by_email: dict[str, User] = {}
    for email, pw, full_name, phone, role in users_spec:
        u = User(
            email=email.lower(),
            password_hash=_pw(pw),
            full_name=full_name,
            phone=phone,
            role=role,
            is_active=True,
        )
        db.add(u)
        db.flush()
        users_by_email[u.email] = u

    for item in DEMO_INSTRUCTORS:
        u = User(
            email=item["email"].lower(),
            password_hash=_pw("Instructor@12345"),
            full_name=item["full_name"],
            phone=item["phone"],
            role=UserRole.INSTRUCTOR,
            is_active=True,
        )
        db.add(u)
        db.flush()
        users_by_email[u.email] = u

        inst = Instructor(
            user_id=u.id,
            employee_code=item["employee_code"],
            full_name=item["full_name"],
            phone=item["phone"],
            email=item["email"].lower(),
            gender=item["gender"],
            employment_status=EmploymentStatus.ACTIVE,
            licence_number=item["licence_number"],
            licence_expiry=item["licence_expiry"],
            experience_years=item["experience_years"],
            joining_date=item["joining_date"],
            compensation_model=item["compensation_model"],
            compensation_rate=item["compensation_rate"],
            is_active=True,
        )
        db.add(inst)
        db.flush()

        for cat in item["categories"]:
            db.add(
                InstructorVehicleCategory(
                    instructor_id=inst.id,
                    vehicle_category=cat,
                )
            )
        for dow in range(7):
            db.add(
                InstructorShift(
                    instructor_id=inst.id,
                    shift_type=item["shift_type"],
                    day_of_week=dow,
                    start_time=item["shift_start"],
                    end_time=item["shift_end"],
                    is_active=True,
                )
            )

    for vdata in DEMO_VEHICLES:
        db.add(
            Vehicle(
                **vdata,
                is_active=True,
                availability_status=VehicleAvailabilityStatus.AVAILABLE,
                insurance_expiry=date(2027, 6, 30),
                registration_expiry=date(2035, 1, 1),
                puc_expiry=date(2027, 3, 31),
                service_due_date=date(2027, 2, 28),
            )
        )

    get_school_settings(db)
    db.commit()
    return users_by_email


def _seed_monthly_scale(db, *, today: date, actor_id: int) -> None:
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
            else (
                (total_amt * Decimal("0.50")).quantize(Decimal("0.01"))
                if idx < 15
                else Decimal("0.00")
            )
        )
        inv_status = (
            InvoiceStatus.PAID
            if paid_amt >= total_amt
            else (
                InvoiceStatus.PARTIALLY_PAID
                if paid_amt > 0
                else InvoiceStatus.ISSUED
            )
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


def build_canonical_demo_snapshot() -> CanonicalDemoSnapshot:
    """Build a fresh canonical in-memory SQLite demo snapshot without touching PostgreSQL."""
    today = business_today()
    doc_blobs: dict[str, bytes] = {}
    conn, engine, session_factory = create_demo_sqlite_db()
    token = demo_session_ctx.set(_TemplateSeedContext(doc_blobs=doc_blobs))

    try:
        with session_factory() as db:
            users_map = _seed_reference_and_users(db)

            admin_user = db.scalar(
                select(User).where(func.lower(User.email) == "admin@firstgear.com")
            )
            rec_user = db.scalar(
                select(User).where(func.lower(User.email) == "reception@firstgear.com")
            )
            stu_user = db.scalar(
                select(User).where(func.lower(User.email) == "student@firstgear.com")
            )
            stu2_user = db.scalar(
                select(User).where(func.lower(User.email) == "neha.joshi@firstgear.com")
            )
            parent_user = db.scalar(
                select(User).where(func.lower(User.email) == "parent@firstgear.com")
            )
            parent2_user = db.scalar(
                select(User).where(func.lower(User.email) == "meenal.deshpande@firstgear.com")
            )
            anita_user = db.scalar(
                select(User).where(func.lower(User.email) == "anita.sharma@firstgear.com")
            )
            rajesh_user = db.scalar(
                select(User).where(func.lower(User.email) == "rajesh.kulkarni@firstgear.com")
            )
            assert admin_user and rec_user and stu_user and stu2_user
            assert parent_user and parent2_user and anita_user and rajesh_user

            courses = {c.code: c for c in db.scalars(select(Course)).all()}
            instructors = {
                i.employee_code: i for i in db.scalars(select(Instructor)).all()
            }
            vehicles = {
                v.registration_number: v for v in db.scalars(select(Vehicle)).all()
            }
            skills = list(
                db.scalars(
                    select(DrivingSkill)
                    .where(DrivingSkill.is_active.is_(True))
                    .order_by(DrivingSkill.category.asc(), DrivingSkill.name.asc())
                ).all()
            )
            classrooms = list(
                db.scalars(select(Classroom).order_by(Classroom.id.asc())).all()
            )

            anita = instructors["FG-INS-001"]
            rajesh = instructors["FG-INS-002"]
            priya = instructors["FG-INS-003"]
            car1 = vehicles["MH12FG1001"]
            car2 = vehicles["MH12FG1002"]
            scooter1 = vehicles["MH12FG2001"]
            sim1 = vehicles["MH12SIM001"]

            # 1. Primary Pune Leads
            leads_payloads = [
                LeadCreate(
                    full_name="Aarav Kulkarni",
                    phone="9822400001",
                    email="student@firstgear.com",
                    date_of_birth=date(2002, 5, 14),
                    source=EnquirySource.PHONE,
                    vehicle_interest=VehicleInterest.CAR,
                    interested_course_id=courses["CAR_LEARNER"].id,
                    has_learner_license=True,
                    requested_trial=True,
                    pickup_address="Kothrud, Near Karve Statue, Pune",
                    preferred_schedule="Morning 7 AM or Evening 5 PM",
                ),
                LeadCreate(
                    full_name="Neha Joshi",
                    phone="9822400002",
                    email="neha.joshi@firstgear.com",
                    date_of_birth=date(2000, 11, 22),
                    source=EnquirySource.WALK_IN,
                    vehicle_interest=VehicleInterest.CAR,
                    interested_course_id=courses["CAR_LICENCE"].id,
                    has_learner_license=True,
                    requested_trial=False,
                    pickup_address="Baner Road, Balewadi High Street, Pune",
                    preferred_schedule="Morning 9 AM",
                ),
                LeadCreate(
                    full_name="Rohan Deshpande",
                    phone="9822400003",
                    email="rohan.deshpande@firstgear.com",
                    date_of_birth=date(2004, 2, 8),
                    source=EnquirySource.WHATSAPP,
                    vehicle_interest=VehicleInterest.TWO_WHEELER,
                    interested_course_id=courses["TWO_WHEELER"].id,
                    has_learner_license=False,
                    requested_trial=False,
                    pickup_address="Viman Nagar, Pune",
                    preferred_schedule="Evening 6 PM",
                ),
                LeadCreate(
                    full_name="Karan Mehta",
                    phone="9822400004",
                    email="karan.mehta@firstgear.com",
                    date_of_birth=date(1998, 7, 19),
                    source=EnquirySource.PHONE,
                    vehicle_interest=VehicleInterest.CAR,
                    interested_course_id=courses["REFRESHER"].id,
                    has_learner_license=True,
                    requested_trial=False,
                    pickup_address="Aundh, Pune",
                    preferred_schedule="Afternoon",
                ),
                LeadCreate(
                    full_name="Snehal Pawar",
                    phone="9822400005",
                    email="snehal.pawar@firstgear.com",
                    date_of_birth=date(2003, 3, 27),
                    source=EnquirySource.WHATSAPP,
                    vehicle_interest=VehicleInterest.CAR,
                    interested_course_id=courses["CAR_LEARNER"].id,
                    has_learner_license=False,
                    requested_trial=True,
                    pickup_address="Wakad, Pune",
                    preferred_schedule="Morning 9 AM (Female instructor)",
                ),
                LeadCreate(
                    full_name="Divya Nair",
                    phone="9822400006",
                    email="divya.nair@firstgear.com",
                    date_of_birth=date(2001, 12, 3),
                    source=EnquirySource.WHATSAPP,
                    vehicle_interest=VehicleInterest.TWO_WHEELER,
                    interested_course_id=courses["TWO_WHEELER"].id,
                    has_learner_license=False,
                    requested_trial=False,
                    pickup_address="Koregaon Park, Pune",
                    preferred_schedule="Evening 5 PM",
                ),
            ]
            created_leads = [
                create_lead_record(db, p, rec_user) for p in leads_payloads
            ]

            add_lead_follow_up(
                db,
                created_leads[5].id,
                LeadFollowUpCreate(
                    channel=EnquirySource.WHATSAPP,
                    notes="Sent Two-Wheeler package brochure and 6 PM evening batch slots.",
                    next_follow_up_at=_ist_dt(today + timedelta(days=1), 11),
                ),
                rec_user,
            )
            create_trial_lesson_booking(
                db,
                lead_id=created_leads[4].id,
                data=TrialScheduleRequest(
                    start_time=_ist_dt(today + timedelta(days=1), 9),
                    duration_minutes=30,
                    preferred_instructor_gender="female",
                ),
                actor_user=rec_user,
            )

            t_aarav = create_trial_lesson_booking(
                db,
                lead_id=created_leads[0].id,
                data=TrialScheduleRequest(
                    start_time=_ist_dt(today - timedelta(days=4), 8),
                    duration_minutes=30,
                    preferred_instructor_gender="any",
                ),
                actor_user=rec_user,
            )
            record_trial_result_for_lead(
                db,
                created_leads[0].id,
                TrialResultRequest(
                    result=TrialResult.PASSED,
                    notes="Good coordination; recommended Car Learner package.",
                    booking_id=t_aarav.id,
                ),
                rec_user,
            )

            aarav = convert_lead_to_student(
                db,
                created_leads[0].id,
                StudentConversionRequest(
                    address="Flat 402, Karve Road, Kothrud, Pune",
                    requires_pickup=True,
                    preferred_instructor_gender=GenderPreference.ANY,
                ),
                actor_user=rec_user,
            )
            neha = convert_lead_to_student(
                db,
                created_leads[1].id,
                StudentConversionRequest(
                    address="Baner High Street, Pune",
                    requires_pickup=True,
                    preferred_instructor_gender=GenderPreference.FEMALE,
                ),
                actor_user=rec_user,
            )
            rohan = convert_lead_to_student(
                db,
                created_leads[2].id,
                StudentConversionRequest(
                    address="Viman Nagar, Pune",
                    requires_pickup=False,
                    preferred_instructor_gender=GenderPreference.ANY,
                ),
                actor_user=rec_user,
            )
            karan = convert_lead_to_student(
                db,
                created_leads[3].id,
                StudentConversionRequest(
                    address="Aundh, Pune",
                    requires_pickup=False,
                    preferred_instructor_gender=GenderPreference.MALE,
                ),
                actor_user=rec_user,
            )

            # Link student logins & guardians
            aarav.user_id = stu_user.id
            neha.user_id = stu2_user.id
            g_sanjay = Guardian(
                user_id=parent_user.id,
                full_name="Sanjay Kulkarni",
                phone="9822400099",
                email="parent@firstgear.com",
            )
            g_meenal = Guardian(
                user_id=parent2_user.id,
                full_name="Meenal Deshpande",
                phone="9822400088",
                email="meenal.deshpande@firstgear.com",
            )
            db.add_all([g_sanjay, g_meenal])
            db.flush()
            db.add_all(
                [
                    StudentGuardian(
                        student_id=aarav.id,
                        guardian_id=g_sanjay.id,
                        relationship_type=GuardianRelationship.FATHER,
                        is_primary=True,
                        can_view_progress=True,
                        can_receive_notifications=True,
                        can_view_payments=True,
                        can_view_bookings=True,
                        can_view_documents=True,
                    ),
                    StudentGuardian(
                        student_id=rohan.id,
                        guardian_id=g_meenal.id,
                        relationship_type=GuardianRelationship.MOTHER,
                        is_primary=True,
                        can_view_progress=True,
                        can_receive_notifications=True,
                        can_view_payments=False,
                        can_view_bookings=True,
                        can_view_documents=False,
                    ),
                ]
            )

            # Seed KYC documents into in-memory doc_blobs
            pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
            pdf_key = f"{uuid4().hex}.pdf"
            doc_blobs[pdf_key] = pdf_bytes
            doc_aarav = Document(
                owner_type=DocumentOwnerType.STUDENT,
                owner_id=aarav.id,
                student_id=aarav.id,
                document_type=DocumentType.IDENTITY_PROOF,
                original_filename="aarav_aadhaar.pdf",
                content_type="application/pdf",
                file_size_bytes=len(pdf_bytes),
                storage_key=pdf_key,
                checksum_sha256=compute_sha256(pdf_bytes),
                upload_status=UploadStatus.UPLOADED,
                verification_status=VerificationStatus.PENDING,
                notes="Verified Aadhaar KYC at front desk",
                uploaded_by_id=rec_user.id,
            )
            png_bytes = b"\x89PNG\r\n\x1a\nIHDR"
            png_key = f"{uuid4().hex}.png"
            doc_blobs[png_key] = png_bytes
            doc_neha = Document(
                owner_type=DocumentOwnerType.STUDENT,
                owner_id=neha.id,
                student_id=neha.id,
                document_type=DocumentType.LEARNERS_LICENCE,
                original_filename="neha_ll_scan.png",
                content_type="image/png",
                file_size_bytes=len(png_bytes),
                storage_key=png_key,
                checksum_sha256=compute_sha256(png_bytes),
                upload_status=UploadStatus.UPLOADED,
                verification_status=VerificationStatus.PENDING,
                notes="Pending staff review",
                uploaded_by_id=rec_user.id,
            )
            db.add_all([doc_aarav, doc_neha])
            db.commit()
            db.refresh(doc_aarav)
            verify_document(
                db,
                doc_id=doc_aarav.id,
                data=DocumentVerifyRequest(status=VerificationStatus.VERIFIED),
                actor_user=rec_user,
            )

            # 2. Enrolments, E-Sign, GST Invoices & Payments
            enr_aarav = create_enrollment(
                db,
                EnrollmentCreate(
                    student_id=aarav.id, course_id=courses["CAR_LEARNER"].id
                ),
                created_by_id=rec_user.id,
            )
            record_enrollment_esign(
                db,
                enrollment_id=enr_aarav.id,
                data=ESignEnrollmentRequest(
                    signer_name="Aarav Kulkarni",
                    accepted_terms=True,
                    terms_version="FG-ENR-TERMS-v2026.1",
                    signature_channel="student_portal",
                    signature_data_url=_demo_signature_data_url(),
                ),
                actor_user=stu_user,
            )
            inv_aarav = create_invoice_from_enrollment(
                db,
                enrollment_id=enr_aarav.id,
                data=EnrollmentInvoiceCreate(
                    is_taxable=True,
                    tax_rate_percent=Decimal("18.00"),
                    govt_rto_fee_amount=Decimal("1000.00"),
                    govt_rto_fee_description="MH12 Pune LL/DL Statutory Govt Fee",
                ),
                actor_user=rec_user,
            )
            record_payment(
                db,
                invoice_id=inv_aarav["id"],
                data=PaymentRecordRequest(
                    amount=Decimal("5000.00"),
                    payment_method=PaymentMethod.UPI,
                    reference_number="UPI-FG-88412",
                    idempotency_key="demo-aarav-part1",
                ),
                actor_user=rec_user,
            )

            enr_neha = create_enrollment(
                db,
                EnrollmentCreate(
                    student_id=neha.id, course_id=courses["CAR_LICENCE"].id
                ),
                created_by_id=rec_user.id,
            )
            inv_neha = create_invoice_from_enrollment(
                db,
                enrollment_id=enr_neha.id,
                data=EnrollmentInvoiceCreate(
                    is_taxable=True, tax_rate_percent=Decimal("18.00")
                ),
                actor_user=rec_user,
            )
            record_payment(
                db,
                invoice_id=inv_neha["id"],
                data=PaymentRecordRequest(
                    amount=Decimal(inv_neha["total_amount"]),
                    payment_method=PaymentMethod.CARD,
                    reference_number="POS-44109",
                    idempotency_key="demo-neha-full",
                ),
                actor_user=rec_user,
            )

            enr_rohan = create_enrollment(
                db,
                EnrollmentCreate(
                    student_id=rohan.id, course_id=courses["TWO_WHEELER"].id
                ),
                created_by_id=rec_user.id,
            )
            inv_rohan = create_invoice_from_enrollment(
                db,
                enrollment_id=enr_rohan.id,
                data=EnrollmentInvoiceCreate(
                    is_taxable=True, tax_rate_percent=Decimal("18.00")
                ),
                actor_user=rec_user,
            )
            record_payment(
                db,
                invoice_id=inv_rohan["id"],
                data=PaymentRecordRequest(
                    amount=Decimal(inv_rohan["total_amount"]),
                    payment_method=PaymentMethod.CASH,
                    reference_number="RCPT-CASH-101",
                    idempotency_key="demo-rohan-full",
                ),
                actor_user=rec_user,
            )

            enr_karan = create_enrollment(
                db,
                EnrollmentCreate(
                    student_id=karan.id,
                    course_id=courses["REFRESHER"].id,
                    quantity=2,
                ),
                created_by_id=rec_user.id,
            )
            create_invoice_from_enrollment(
                db,
                enrollment_id=enr_karan.id,
                data=EnrollmentInvoiceCreate(
                    is_taxable=True, tax_rate_percent=Decimal("18.00")
                ),
                actor_user=rec_user,
            )

            # 3. Historical completed lessons & evaluations
            past_slots = [
                (enr_aarav.id, anita.id, car1.id, anita_user, today - timedelta(days=3), 7, 4, "Good steering control on straight stretches.", "Clutch bite timing on slope", "Hill start clutch control"),
                (enr_neha.id, anita.id, car2.id, anita_user, today - timedelta(days=2), 9, 5, "Confident mirror checks and clean gear downshifts.", None, "Reverse bay parking"),
                (enr_rohan.id, rajesh.id, scooter1.id, rajesh_user, today - timedelta(days=1), 11, 4, "Balanced slow-speed weaving and figure-8 drills.", "Left turn indicator timing", "Roundabout signalling"),
                (enr_aarav.id, anita.id, car1.id, anita_user, today, 7, 4, "Steady improvement in 2nd to 3rd gear transitions in traffic.", "Tight U-turn positioning", "Parallel parking"),
            ]
            for eid, iid, vid, i_actor, d, hh, rating, notes, weak, nxt in past_slots:
                bkg = create_lesson_booking(
                    db,
                    BookingCreate(
                        enrollment_id=eid,
                        start_time=_ist_dt(d, hh),
                        instructor_id=iid,
                        vehicle_id=vid,
                    ),
                    actor_user=rec_user,
                )
                complete_lesson_booking(
                    db,
                    booking_id=bkg.id,
                    data=LessonCompleteRequest(
                        overall_rating=rating,
                        summary_notes=notes,
                        weak_areas=weak,
                        recommended_next_practice=nxt,
                        skills_practised=[
                            SkillRatingInput(
                                skill_id=skills[0].id,
                                rating=rating,
                                weak_area_flagged=False,
                            ),
                            SkillRatingInput(
                                skill_id=skills[4].id,
                                rating=max(2, rating - 1),
                                weak_area_flagged=rating < 5,
                            ),
                        ],
                    ),
                    actor_user=i_actor,
                )

            today_schedule = [
                (enr_neha.id, anita.id, car2.id, today, 10, 0),
                (enr_rohan.id, rajesh.id, scooter1.id, today, 11, 30),
                (enr_aarav.id, priya.id, car1.id, today, 15, 0),
                (enr_neha.id, priya.id, car2.id, today, 16, 30),
                (enr_rohan.id, priya.id, scooter1.id, today, 18, 0),
                (enr_aarav.id, anita.id, car1.id, today + timedelta(days=1), 7, 30),
            ]
            for eid, iid, vid, d, hh, mm in today_schedule:
                create_lesson_booking(
                    db,
                    BookingCreate(
                        enrollment_id=eid,
                        start_time=_ist_dt(d, hh, mm),
                        instructor_id=iid,
                        vehicle_id=vid,
                        pickup_required=True,
                    ),
                    actor_user=rec_user,
                )

            aarav_credits = get_enrollment_credit_balances(db, enr_aarav.id)
            rohan_credits = get_enrollment_credit_balances(db, enr_rohan.id)
            sim_comp = next(
                (c for c in aarav_credits if c["component_type"] == "simulator_session"),
                None,
            )
            theory_comp = next(
                (c for c in aarav_credits if c["component_type"] == "theory_access"),
                None,
            )
            signs_comp = next(
                (c for c in rohan_credits if c["component_type"] == "road_signs_class"),
                None,
            )
            if sim_comp:
                create_lesson_booking(
                    db,
                    BookingCreate(
                        enrollment_id=enr_aarav.id,
                        enrollment_component_id=sim_comp["component_id"],
                        start_time=_ist_dt(today + timedelta(days=1), 11, 0),
                        instructor_id=anita.id,
                        vehicle_id=sim1.id,
                    ),
                    actor_user=rec_user,
                )
            if classrooms and theory_comp:
                create_lesson_booking(
                    db,
                    BookingCreate(
                        enrollment_id=enr_aarav.id,
                        enrollment_component_id=theory_comp["component_id"],
                        start_time=_ist_dt(today + timedelta(days=1), 12, 0),
                        instructor_id=anita.id,
                        classroom_id=classrooms[0].id,
                    ),
                    actor_user=rec_user,
                )
            if classrooms and signs_comp:
                create_lesson_booking(
                    db,
                    BookingCreate(
                        enrollment_id=enr_rohan.id,
                        enrollment_component_id=signs_comp["component_id"],
                        start_time=_ist_dt(today + timedelta(days=1), 10, 0),
                        instructor_id=anita.id,
                        classroom_id=classrooms[0].id,
                    ),
                    actor_user=rec_user,
                )

            # 4. Practice Theory Test Attempt for Aarav (100% score)
            att = start_practice_attempt(
                db,
                AttemptCreateRequest(
                    question_count=5, pass_percentage=Decimal("70.00")
                ),
                actor_user=stu_user,
            )
            bank_qs = {
                q.id: q.correct_option
                for q in db.scalars(select(Question)).all()
            }
            submit_practice_attempt(
                db,
                attempt_id=att["attempt_id"],
                data=AttemptSubmitRequest(
                    answers=[
                        AnswerInput(
                            question_id=q.id,
                            selected_option=bank_qs[q.id],
                        )
                        for q in att["questions"]
                    ]
                ),
                actor_user=stu_user,
            )

            # 5. Licence & RTO Cases
            lc_neha = create_licence_case(
                db,
                LicenceCaseCreate(
                    student_id=neha.id,
                    enrollment_id=enr_neha.id,
                    rto_office="MH12 Pune RTO (Sangamwadi)",
                    vehicle_class="LMV",
                    documents_submitted=True,
                    ll_application_number="MH12-LL-APP-901",
                ),
                actor_user=rec_user,
            )
            record_learners_licence(
                db,
                case_id=lc_neha.id,
                data=LearnersLicenceRecordRequest(
                    ll_number="MH1220260044112",
                    ll_issue_date=today - timedelta(days=36),
                    documents_submitted=True,
                ),
                actor_user=rec_user,
            )
            book_rto_driving_test(
                db,
                case_id=lc_neha.id,
                data=RTOTestBookRequest(
                    test_date=_ist_dt(today + timedelta(days=5), 10),
                    duration_minutes=120,
                    require_school_vehicle=True,
                ),
                actor_user=rec_user,
            )

            lc_aarav = create_licence_case(
                db,
                LicenceCaseCreate(
                    student_id=aarav.id,
                    enrollment_id=enr_aarav.id,
                    rto_office="MH12 Pune RTO (Sangamwadi)",
                    vehicle_class="LMV",
                    documents_submitted=True,
                    ll_application_number="MH12-LL-APP-884",
                ),
                actor_user=rec_user,
            )
            record_learners_licence(
                db,
                case_id=lc_aarav.id,
                data=LearnersLicenceRecordRequest(
                    ll_number="MH1220260011904",
                    ll_issue_date=today - timedelta(days=165),
                    documents_submitted=True,
                ),
                actor_user=rec_user,
            )

            # 6. Fleet logs, maintenance, expenses, and insurance expiry alert
            log_vehicle_fuel(
                db,
                car1.id,
                FuelLogCreate(
                    logged_at=_ist_dt(today - timedelta(days=1), 8),
                    litres=Decimal("24.50"),
                    cost=Decimal("2580.00"),
                    odometer_km=24820,
                    fuel_station="IndianOil Kothrud",
                ),
                actor_user=rec_user,
            )
            if "MH12FG1011" in vehicles:
                create_maintenance_record(
                    db,
                    vehicles["MH12FG1011"].id,
                    MaintenanceCreate(
                        maintenance_type="routine_service",
                        description="Scheduled 30,000 km periodic service & dual-control pedal calibration",
                        odometer_km=29950,
                        estimated_cost=Decimal("4200.00"),
                        vendor_name="Pune Auto Care",
                        scheduled_start_at=_ist_dt(today + timedelta(days=2), 9),
                        scheduled_end_at=_ist_dt(today + timedelta(days=2), 14),
                        mark_vehicle_in_maintenance=False,
                    ),
                    actor_user=admin_user,
                )
            record_vehicle_expense(
                db,
                car2.id,
                VehicleExpenseCreate(
                    category="servicing",
                    amount=Decimal("3450.00"),
                    incurred_on=today - timedelta(days=2),
                    description="40,000 km brake pad inspection & CNG tune-up",
                    vendor_name="Pune Auto Care",
                ),
                actor_user=admin_user,
            )
            update_vehicle(
                db,
                car2.id,
                VehicleUpdate(insurance_expiry=today + timedelta(days=14)),
                actor_user=admin_user,
            )

            # 6b. Rohan LL + Passed RTO Test -> generates Next Course Offer
            lc_rohan = create_licence_case(
                db,
                LicenceCaseCreate(
                    student_id=rohan.id,
                    enrollment_id=enr_rohan.id,
                    rto_office="MH12 Pune RTO (Sangamwadi)",
                    vehicle_class="MCWG",
                    documents_submitted=True,
                    ll_application_number="MH12-MCWG-APP-702",
                ),
                actor_user=rec_user,
            )
            record_learners_licence(
                db,
                case_id=lc_rohan.id,
                data=LearnersLicenceRecordRequest(
                    ll_number="MH1220260033811",
                    ll_issue_date=today - timedelta(days=45),
                    documents_submitted=True,
                ),
                actor_user=rec_user,
            )
            att_rohan = book_rto_driving_test(
                db,
                case_id=lc_rohan.id,
                data=RTOTestBookRequest(
                    test_date=_ist_dt(today - timedelta(days=1), 10),
                    duration_minutes=60,
                    require_school_vehicle=False,
                ),
                actor_user=rec_user,
            )
            record_rto_test_result(
                db,
                attempt_id=att_rohan.id,
                data=RTOTestResultRequest(outcome="passed"),
                actor_user=rec_user,
            )

            # 7. Monthly cohort volume + outbox processing
            _seed_monthly_scale(db, today=today, actor_id=rec_user.id)
            scan_and_enqueue_reminders(db)
            process_due_notifications(db, provider=LoggingNotificationProvider())

            canonical_users = {
                email: CanonicalDemoUser(
                    id=u.id,
                    email=u.email,
                    password_hash=u.password_hash,
                    role=u.role,
                    is_active=u.is_active,
                    full_name=u.full_name,
                    phone=u.phone,
                )
                for email, u in users_map.items()
            }

        sqlite_bytes = conn.serialize()
        return CanonicalDemoSnapshot(
            built_date=today,
            sqlite_bytes=sqlite_bytes,
            doc_blobs=doc_blobs,
            users_by_email=canonical_users,
        )
    finally:
        demo_session_ctx.reset(token)
        engine.dispose()
        conn.close()
