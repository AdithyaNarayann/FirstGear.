from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.timezone import utc_now
from app.modules.admissions.models import (
    Lead,
    LeadFollowUp,
    LeadStatus,
    TrialResult,
)
from app.modules.admissions.schemas import (
    LeadCreate,
    LeadFollowUpCreate,
    LeadUpdate,
    TrialResultRequest,
)
from app.modules.admissions.schemas_conversion import StudentConversionRequest
from app.modules.audit.service import record_audit
from app.modules.courses.models import Course
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Student, StudentLicenceStatus
from app.modules.students.service import validate_student_dob


def _validate_staff_assignee(db: Session, staff_id: int | None) -> None:
    if staff_id is None:
        return
    staff = db.get(User, staff_id)
    if not staff or not staff.is_active or staff.role not in (
        UserRole.ADMIN,
        UserRole.RECEPTIONIST,
    ):
        raise HTTPException(
            400, "Assigned staff must be an active admin or receptionist"
        )


def create_lead_record(
    db: Session, data: LeadCreate, actor_user: User
) -> Lead:
    name = data.full_name.strip()
    phone = data.phone.strip()
    email = str(data.email).strip().lower() if data.email else None

    validate_student_dob(data.date_of_birth)
    _validate_staff_assignee(db, data.assigned_staff_id)

    if data.interested_course_id is not None:
        course = db.get(Course, data.interested_course_id)
        if not course or not course.is_active:
            raise HTTPException(404, "Interested active course not found")

    active_statuses = [
        LeadStatus.NEW,
        LeadStatus.CONTACTED,
        LeadStatus.TRIAL_SCHEDULED,
        LeadStatus.TRIAL_COMPLETED,
    ]
    duplicate = db.scalar(
        select(Lead).where(
            func.lower(Lead.full_name) == name.lower(),
            Lead.phone == phone,
            Lead.status.in_(active_statuses),
        )
    )
    if duplicate:
        raise HTTPException(
            status_code=409,
            detail="An active enquiry for this learner already exists",
        )

    lead = Lead(
        **data.model_dump(exclude={"full_name", "phone", "email"}),
        full_name=name,
        phone=phone,
        email=email,
        created_by_id=actor_user.id,
    )
    db.add(lead)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="LEAD_CREATED",
        entity_type="lead",
        entity_id=lead.id,
        new_values={
            "full_name": lead.full_name,
            "phone": lead.phone,
            "source": lead.source.value,
        },
    )
    db.commit()
    db.refresh(lead)
    return lead


def update_lead_record(
    db: Session, lead_id: int, data: LeadUpdate, actor_user: User
) -> Lead:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())
    if not lead:
        raise HTTPException(404, "Enquiry not found")
    if lead.status == LeadStatus.CONVERTED:
        raise HTTPException(409, "Converted enquiry cannot be edited")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    if "date_of_birth" in updates:
        validate_student_dob(updates["date_of_birth"])
    if "assigned_staff_id" in updates:
        _validate_staff_assignee(db, updates["assigned_staff_id"])
    if "interested_course_id" in updates and updates["interested_course_id"] is not None:
        course = db.get(Course, updates["interested_course_id"])
        if not course or not course.is_active:
            raise HTTPException(404, "Interested active course not found")
    if "full_name" in updates:
        if updates["full_name"] is None:
            raise HTTPException(422, "full_name cannot be null")
        updates["full_name"] = updates["full_name"].strip()
    if "phone" in updates:
        if updates["phone"] is None:
            raise HTTPException(422, "phone cannot be null")
        updates["phone"] = updates["phone"].strip()
    if "email" in updates and updates["email"] is not None:
        updates["email"] = str(updates["email"]).strip().lower()

    previous = {k: getattr(lead, k) for k in updates}
    for k, v in updates.items():
        setattr(lead, k, v)

    record_audit(
        db,
        actor_user=actor_user,
        action="LEAD_UPDATED",
        entity_type="lead",
        entity_id=lead.id,
        previous_values=previous,
        new_values=updates,
    )
    db.commit()
    db.refresh(lead)
    return lead


def add_lead_follow_up(
    db: Session, lead_id: int, data: LeadFollowUpCreate, actor_user: User
) -> LeadFollowUp:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())
    if not lead:
        raise HTTPException(404, "Enquiry not found")

    followup = LeadFollowUp(
        lead_id=lead.id,
        staff_user_id=actor_user.id,
        channel=data.channel,
        notes=data.notes.strip(),
        next_follow_up_at=data.next_follow_up_at,
    )
    db.add(followup)
    if lead.status == LeadStatus.NEW:
        lead.status = LeadStatus.CONTACTED
    if data.next_follow_up_at is not None:
        lead.next_follow_up_at = data.next_follow_up_at

    record_audit(
        db,
        actor_user=actor_user,
        action="LEAD_FOLLOW_UP_ADDED",
        entity_type="lead",
        entity_id=lead.id,
        new_values={"channel": data.channel.value, "notes": followup.notes},
    )
    db.commit()
    db.refresh(followup)
    return followup


def record_trial_result_for_lead(
    db: Session, lead_id: int, data: TrialResultRequest, actor_user: User
) -> Lead:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())
    if not lead:
        raise HTTPException(404, "Enquiry not found")

    if lead.status in (LeadStatus.CONVERTED, LeadStatus.LOST):
        raise HTTPException(
            409, f"Cannot record trial result for {lead.status.value} enquiry"
        )

    booking = None
    if data.booking_id is not None:
        booking = db.scalar(
            select(LessonBooking)
            .where(
                LessonBooking.id == data.booking_id,
                LessonBooking.lead_id == lead.id,
                LessonBooking.is_trial.is_(True),
            )
            .with_for_update()
        )
        if not booking:
            raise HTTPException(404, "Trial booking not found for this enquiry")
    else:
        booking = db.scalar(
            select(LessonBooking)
            .where(
                LessonBooking.lead_id == lead.id,
                LessonBooking.is_trial.is_(True),
                LessonBooking.status.in_(
                    [
                        LessonBookingStatus.SCHEDULED,
                        LessonBookingStatus.RESCHEDULED,
                        LessonBookingStatus.IN_PROGRESS,
                    ]
                ),
            )
            .order_by(LessonBooking.start_time.desc())
            .with_for_update()
        )

    if booking and booking.status not in (
        LessonBookingStatus.COMPLETED,
        LessonBookingStatus.NO_SHOW,
    ):
        booking.status = (
            LessonBookingStatus.NO_SHOW
            if data.result == TrialResult.NO_SHOW
            else LessonBookingStatus.COMPLETED
        )

    lead.trial_result = data.result
    lead.trial_notes = data.notes
    lead.status = (
        LeadStatus.LOST
        if data.result == TrialResult.NOT_INTERESTED
        else LeadStatus.TRIAL_COMPLETED
    )

    record_audit(
        db,
        actor_user=actor_user,
        action="LEAD_TRIAL_RESULT_RECORDED",
        entity_type="lead",
        entity_id=lead.id,
        new_values={
            "trial_result": data.result.value,
            "lead_status": lead.status.value,
        },
    )
    db.commit()
    db.refresh(lead)
    return lead


def convert_lead_to_student(
    db: Session,
    lead_id: int,
    data: StudentConversionRequest,
    actor_user: User | None = None,
) -> Student:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())

    if not lead:
        raise HTTPException(404, "Enquiry not found")

    if lead.status == LeadStatus.CONVERTED:
        raise HTTPException(409, "Enquiry already converted")

    if lead.status == LeadStatus.LOST:
        raise HTTPException(409, "Lost enquiry cannot be converted")

    if lead.requested_trial and lead.status != LeadStatus.TRIAL_COMPLETED:
        raise HTTPException(
            409,
            "Complete the requested trial lesson before conversion",
        )

    existing_for_lead = db.scalar(
        select(Student).where(Student.lead_id == lead.id)
    )
    if existing_for_lead:
        raise HTTPException(409, "This enquiry has already been converted")

    normalized_email = lead.email.strip().lower() if lead.email else None
    if normalized_email:
        existing_email = db.scalar(
            select(Student).where(func.lower(Student.email) == normalized_email)
        )
        if existing_email:
            raise HTTPException(
                409,
                "A student profile with this email address already exists",
            )

    existing_phone_name = db.scalar(
        select(Student).where(
            func.lower(Student.full_name) == lead.full_name.strip().lower(),
            Student.phone == lead.phone.strip(),
        )
    )
    if existing_phone_name:
        raise HTTPException(
            409,
            "A student profile with this name and phone number already exists",
        )

    validate_student_dob(lead.date_of_birth)

    resolved_pickup_address = (
        data.pickup_address
        if data.pickup_address is not None
        else lead.pickup_address
    )
    resolved_requires_pickup = (
        data.requires_pickup
        if data.requires_pickup is not None
        else bool(resolved_pickup_address and resolved_pickup_address.strip())
    )
    resolved_gender = (
        data.preferred_instructor_gender
        if data.preferred_instructor_gender is not None
        else lead.preferred_instructor_gender
    )

    student = Student(
        lead_id=lead.id,
        full_name=lead.full_name.strip(),
        phone=lead.phone.strip(),
        email=normalized_email,
        date_of_birth=lead.date_of_birth,
        address=data.address,
        pickup_address=resolved_pickup_address,
        requires_pickup=resolved_requires_pickup,
        has_learner_license=lead.has_learner_license,
        licence_status=(
            StudentLicenceStatus.LL_ISSUED
            if lead.has_learner_license
            else StudentLicenceStatus.NONE
        ),
        preferred_instructor_gender=resolved_gender,
        emergency_contact_name=data.emergency_contact_name,
        emergency_contact_phone=data.emergency_contact_phone,
    )

    db.add(student)
    db.flush()

    # Backfill student_id onto any trial lesson bookings created for this lead.
    from app.modules.scheduling.models import LessonBooking

    trial_bookings = db.scalars(
        select(LessonBooking)
        .where(LessonBooking.lead_id == lead.id, LessonBooking.student_id.is_(None))
        .with_for_update()
    ).all()
    for booking in trial_bookings:
        booking.student_id = student.id

    lead.status = LeadStatus.CONVERTED
    lead.converted_at = utc_now()

    record_audit(
        db,
        actor_user=actor_user,
        action="LEAD_CONVERTED_TO_STUDENT",
        entity_type="lead",
        entity_id=lead.id,
        new_values={"student_id": student.id},
    )

    try:
        db.commit()
        db.refresh(student)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This enquiry has already been converted")

    return student
