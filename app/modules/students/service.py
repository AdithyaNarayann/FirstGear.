from datetime import date

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import business_today
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.students.models import (
    Guardian,
    Student,
    StudentGuardian,
    StudentLicenceStatus,
)
from app.modules.students.schemas import StudentCreate


def compute_age_years(dob: date, as_of: date | None = None) -> int:
    today = as_of or business_today()
    years = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    return years


def validate_student_dob(dob: date | None) -> int | None:
    if dob is None:
        return None
    today = business_today()
    if dob > today:
        raise HTTPException(422, "date_of_birth cannot be in the future")
    age = compute_age_years(dob, today)
    if age < settings.MIN_AGE_TWO_WHEELER:
        raise HTTPException(
            422,
            f"Learner must be at least {settings.MIN_AGE_TWO_WHEELER} years old",
        )
    if age > 100:
        raise HTTPException(422, "date_of_birth is outside valid age range")
    return age


def validate_course_age_eligibility(student: Student, required_vehicle_types: set[str | None]) -> None:
    if student.date_of_birth is None:
        return
    age = compute_age_years(student.date_of_birth)
    if "dual_control_car" in required_vehicle_types or "car" in required_vehicle_types:
        if age < settings.MIN_AGE_CAR:
            raise HTTPException(
                422,
                f"Learner must be at least {settings.MIN_AGE_CAR} years old for car courses",
            )
    elif age < settings.MIN_AGE_TWO_WHEELER:
        raise HTTPException(
            422,
            f"Learner must be at least {settings.MIN_AGE_TWO_WHEELER} years old",
        )


def visible_students_query(db: Session, user: User):
    query = select(Student)

    if user.role in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        return query

    if user.role == UserRole.STUDENT:
        return query.where(Student.user_id == user.id)

    if user.role == UserRole.PARENT:
        return (
            query.join(StudentGuardian, StudentGuardian.student_id == Student.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(Guardian.user_id == user.id)
            .distinct()
        )

    if user.role == UserRole.INSTRUCTOR:
        from app.modules.instructors.models import Instructor
        from app.modules.scheduling.models import LessonBooking

        instructor = db.scalar(select(Instructor).where(Instructor.user_id == user.id))
        if not instructor:
            return query.where(Student.id == -1)
        return (
            query.join(LessonBooking, LessonBooking.student_id == Student.id)
            .where(LessonBooking.instructor_id == instructor.id)
            .distinct()
        )

    raise HTTPException(status_code=403, detail="You cannot access student profiles")


def get_visible_student(db: Session, student_id: int, user: User) -> Student:
    student = db.scalar(
        visible_students_query(db, user).where(Student.id == student_id)
    )
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


def assert_student_guardian_permission(
    db: Session, student_id: int, user: User, permission_field: str
) -> Student:
    """Verify visibility and, for parents, confirm explicit granular StudentGuardian permission."""
    student = get_visible_student(db, student_id, user)
    if user.role == UserRole.PARENT:
        perm_col = getattr(StudentGuardian, permission_field)
        allowed = db.scalar(
            select(StudentGuardian.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                StudentGuardian.student_id == student.id,
                Guardian.user_id == user.id,
                perm_col.is_(True),
            )
            .limit(1)
        )
        if not allowed:
            raise HTTPException(
                status_code=403,
                detail=f"Guardian does not have {permission_field} permission for this learner",
            )
    return student


def assert_student_progress_access(db: Session, student_id: int, user: User) -> Student:
    """Verify user can view a student's progress/lessons/assessments/enrolments."""
    return assert_student_guardian_permission(db, student_id, user, "can_view_progress")


def create_student_direct(
    db: Session, data: StudentCreate, actor_user: User
) -> Student:
    validate_student_dob(data.date_of_birth)
    name = data.full_name.strip()
    phone = data.phone.strip()
    email = str(data.email).strip().lower() if data.email else None

    if email:
        existing_email = db.scalar(
            select(Student).where(func.lower(Student.email) == email)
        )
        if existing_email:
            raise HTTPException(409, "A student with this email already exists")

    existing_phone_name = db.scalar(
        select(Student).where(
            func.lower(Student.full_name) == name.lower(),
            Student.phone == phone,
        )
    )
    if existing_phone_name:
        raise HTTPException(
            409, "A student with this name and phone number already exists"
        )

    licence_status = data.licence_status
    if data.has_learner_license and licence_status == StudentLicenceStatus.NONE:
        licence_status = StudentLicenceStatus.LL_ISSUED

    student = Student(
        full_name=name,
        phone=phone,
        email=email,
        date_of_birth=data.date_of_birth,
        address=data.address,
        pickup_address=data.pickup_address,
        requires_pickup=data.requires_pickup,
        has_learner_license=data.has_learner_license,
        licence_status=licence_status,
        preferred_instructor_gender=data.preferred_instructor_gender,
        emergency_contact_name=data.emergency_contact_name,
        emergency_contact_phone=data.emergency_contact_phone,
    )
    try:
        db.add(student)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="STUDENT_CREATED",
            entity_type="student",
            entity_id=student.id,
            new_values={"full_name": student.full_name, "phone": student.phone},
        )
        db.commit()
        db.refresh(student)
        return student
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Student could not be created")
