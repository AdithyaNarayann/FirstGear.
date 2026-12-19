from datetime import date, datetime, time, timedelta, timezone
from uuid import uuid4

from fastapi import HTTPException
import psycopg.errors
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import ensure_utc, to_business_tz, utc_now
from app.modules.admissions.models import Lead, LeadStatus, VehicleInterest
from app.modules.admissions.schemas import TrialScheduleRequest
from app.modules.audit.service import record_audit
from app.modules.courses.models import (
    CourseComponentType,
    CreditEntryReason,
    Enrollment,
    EnrollmentComponent,
    EnrollmentStatus,
)
from app.modules.courses.service import (
    consume_component_credit,
    get_component_balance_locked,
    get_component_reserved_count,
)
from app.modules.fleet.models import (
    Vehicle,
    VehicleAvailabilityBlock,
    VehicleAvailabilityStatus,
)
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import (
    EmploymentStatus,
    Instructor,
    InstructorGender,
    InstructorVehicleCategory,
    VehicleCategory,
)
from app.modules.notifications.service import (
    cancel_pending_notifications,
    enqueue_notification,
)
from app.modules.scheduling.models import (
    InstructorLeave,
    InstructorShift,
    LeaveStatus,
    LessonBooking,
    LessonBookingEvent,
    LessonBookingStatus,
    LessonSessionType,
    SchoolHoliday,
)
from app.modules.scheduling.schemas import (
    BookingCancelRequest,
    BookingCreate,
    BookingRescheduleRequest,
    HolidayCreate,
    LeaveCreate,
    ShiftCreate,
)
from app.modules.students.models import GenderPreference, Student

ACTIVE_BOOKING_STATUSES = (
    LessonBookingStatus.SCHEDULED,
    LessonBookingStatus.RESCHEDULED,
    LessonBookingStatus.IN_PROGRESS,
)


def _is_exclusion_violation(exc: IntegrityError) -> bool:
    orig = getattr(exc, "orig", None)
    if isinstance(orig, psycopg.errors.ExclusionViolation):
        return True
    sqlstate = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
    return sqlstate == "23P01"


def _validate_operating_hours(start_utc: datetime, end_utc: datetime) -> tuple[datetime, datetime]:
    local_start = to_business_tz(start_utc)
    local_end = to_business_tz(end_utc)
    open_time = time(settings.OPERATING_START_HOUR, 0)
    close_time = time(settings.OPERATING_END_HOUR, 0)

    if local_start.date() != local_end.date():
        raise HTTPException(
            422,
            f"Lesson must start and end within operating hours ({open_time.strftime('%H:%M')} - {close_time.strftime('%H:%M')} {settings.BUSINESS_TIMEZONE})",
        )
    if local_start.time() < open_time or local_end.time() > close_time:
        raise HTTPException(
            422,
            f"Lessons must be scheduled between {settings.OPERATING_START_HOUR:02d}:00 and {settings.OPERATING_END_HOUR:02d}:00 {settings.BUSINESS_TIMEZONE}",
        )
    return local_start, local_end


def _check_not_holiday(db: Session, local_date: date) -> None:
    holiday = db.scalar(
        select(SchoolHoliday).where(
            SchoolHoliday.holiday_date == local_date,
            SchoolHoliday.is_closed.is_(True),
        )
    )
    if holiday:
        raise HTTPException(
            409, f"School is closed on {local_date.isoformat()} ({holiday.name})"
        )


def _instructor_covers_shift(
    db: Session, instructor_id: int, local_start: datetime, local_end: datetime
) -> bool:
    target_date = local_start.date()
    weekday = target_date.weekday()
    start_t = local_start.time()
    end_t = local_end.time()

    date_shifts = db.scalars(
        select(InstructorShift).where(
            InstructorShift.instructor_id == instructor_id,
            InstructorShift.is_active.is_(True),
            InstructorShift.shift_date == target_date,
        )
    ).all()
    if date_shifts:
        return any(s.start_time <= start_t and s.end_time >= end_t for s in date_shifts)

    weekly_shifts = db.scalars(
        select(InstructorShift).where(
            InstructorShift.instructor_id == instructor_id,
            InstructorShift.is_active.is_(True),
            InstructorShift.shift_date.is_(None),
            InstructorShift.day_of_week == weekday,
        )
    ).all()
    return any(s.start_time <= start_t and s.end_time >= end_t for s in weekly_shifts)


def _instructor_has_leave(
    db: Session, instructor_id: int, start_utc: datetime, end_utc: datetime
) -> bool:
    leave = db.scalar(
        select(InstructorLeave.id)
        .where(
            InstructorLeave.instructor_id == instructor_id,
            InstructorLeave.status == LeaveStatus.APPROVED,
            InstructorLeave.start_at < end_utc,
            InstructorLeave.end_at > start_utc,
        )
        .limit(1)
    )
    return leave is not None


def _instructor_has_booking_conflict(
    db: Session,
    instructor_id: int,
    start_utc: datetime,
    end_utc: datetime,
    exclude_booking_id: int | None = None,
) -> bool:
    query = select(LessonBooking.id).where(
        LessonBooking.instructor_id == instructor_id,
        LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
        LessonBooking.start_time < end_utc,
        LessonBooking.end_time > start_utc,
    )
    if exclude_booking_id is not None:
        query = query.where(LessonBooking.id != exclude_booking_id)
    return db.scalar(query.limit(1)) is not None


def _vehicle_has_block_or_conflict(
    db: Session,
    vehicle_id: int,
    start_utc: datetime,
    end_utc: datetime,
    exclude_booking_id: int | None = None,
) -> bool:
    block = db.scalar(
        select(VehicleAvailabilityBlock.id)
        .where(
            VehicleAvailabilityBlock.vehicle_id == vehicle_id,
            VehicleAvailabilityBlock.start_time < end_utc,
            VehicleAvailabilityBlock.end_time > start_utc,
        )
        .limit(1)
    )
    if block is not None:
        return True

    query = select(LessonBooking.id).where(
        LessonBooking.vehicle_id == vehicle_id,
        LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
        LessonBooking.start_time < end_utc,
        LessonBooking.end_time > start_utc,
    )
    if exclude_booking_id is not None:
        query = query.where(LessonBooking.id != exclude_booking_id)
    return db.scalar(query.limit(1)) is not None


def find_available_vehicle_for_slot(
    db: Session,
    *,
    vehicle_type: VehicleCategory,
    start_time: datetime,
    end_time: datetime,
    exclude_vehicle_id: int | None = None,
    preferred_vehicle_id: int | None = None,
    exclude_booking_id: int | None = None,
) -> Vehicle | None:
    query = select(Vehicle).where(
        Vehicle.is_active.is_(True),
        Vehicle.availability_status == VehicleAvailabilityStatus.AVAILABLE,
        Vehicle.vehicle_type == vehicle_type,
    )
    if exclude_vehicle_id is not None:
        query = query.where(Vehicle.id != exclude_vehicle_id)
    candidates = db.scalars(query.order_by(Vehicle.id.asc())).all()
    if preferred_vehicle_id is not None:
        candidates.sort(key=lambda v: (0 if v.id == preferred_vehicle_id else 1, v.id))

    for veh in candidates:
        if not _vehicle_has_block_or_conflict(
            db, veh.id, start_time, end_time, exclude_booking_id=exclude_booking_id
        ):
            return veh
    return None


def _validate_instructor_eligible(
    db: Session,
    *,
    instructor: Instructor,
    required_category: VehicleCategory,
    gender_pref: str | None,
    start_utc: datetime,
    end_utc: datetime,
    local_start: datetime,
    local_end: datetime,
    exclude_booking_id: int | None = None,
) -> None:
    if not instructor.is_active or instructor.employment_status != EmploymentStatus.ACTIVE:
        raise HTTPException(409, "Instructor is not active or is currently on leave")

    if gender_pref in ("female", "male") and instructor.gender.value != gender_pref:
        raise HTTPException(
            409,
            f"Instructor does not satisfy learner gender preference ({gender_pref})",
        )

    qualified = db.scalar(
        select(InstructorVehicleCategory.id).where(
            InstructorVehicleCategory.instructor_id == instructor.id,
            InstructorVehicleCategory.vehicle_category == required_category,
        )
    )
    if not qualified:
        raise HTTPException(
            409,
            f"Instructor is not qualified for {required_category.value}",
        )

    if not _instructor_covers_shift(db, instructor.id, local_start, local_end):
        raise HTTPException(
            409, "Selected slot is outside instructor's working shift"
        )

    if _instructor_has_leave(db, instructor.id, start_utc, end_utc):
        raise HTTPException(409, "Instructor is on approved leave during this slot")

    if _instructor_has_booking_conflict(
        db, instructor.id, start_utc, end_utc, exclude_booking_id=exclude_booking_id
    ):
        raise HTTPException(
            409, "Instructor already has another lesson in this time slot"
        )


def _validate_vehicle_eligible(
    db: Session,
    *,
    vehicle: Vehicle,
    required_category: VehicleCategory,
    start_utc: datetime,
    end_utc: datetime,
    exclude_booking_id: int | None = None,
) -> None:
    if not vehicle.is_active:
        raise HTTPException(409, "Vehicle is inactive")
    if vehicle.availability_status != VehicleAvailabilityStatus.AVAILABLE:
        raise HTTPException(
            409,
            f"Vehicle is unavailable ({vehicle.availability_status.value})",
        )
    if vehicle.vehicle_type != required_category:
        raise HTTPException(
            409,
            f"Vehicle category {vehicle.vehicle_type.value} does not match required {required_category.value}",
        )
    if _vehicle_has_block_or_conflict(
        db, vehicle.id, start_utc, end_utc, exclude_booking_id=exclude_booking_id
    ):
        raise HTTPException(
            409, "Vehicle already has a reservation or availability block in this slot"
        )


def _select_instructor_and_vehicle(
    db: Session,
    *,
    instructor_id: int | None,
    vehicle_id: int | None,
    required_category: VehicleCategory,
    gender_pref: str | None,
    start_utc: datetime,
    end_utc: datetime,
    local_start: datetime,
    local_end: datetime,
    student_id: int | None = None,
    exclude_booking_id: int | None = None,
) -> tuple[Instructor, Vehicle]:
    if instructor_id is not None:
        instructor = db.scalar(
            select(Instructor)
            .where(Instructor.id == instructor_id)
            .with_for_update()
        )
        if not instructor:
            raise HTTPException(404, "Instructor not found")
        _validate_instructor_eligible(
            db,
            instructor=instructor,
            required_category=required_category,
            gender_pref=gender_pref,
            start_utc=start_utc,
            end_utc=end_utc,
            local_start=local_start,
            local_end=local_end,
            exclude_booking_id=exclude_booking_id,
        )
    else:
        q = (
            select(Instructor)
            .join(
                InstructorVehicleCategory,
                InstructorVehicleCategory.instructor_id == Instructor.id,
            )
            .where(
                Instructor.is_active.is_(True),
                Instructor.employment_status == EmploymentStatus.ACTIVE,
                InstructorVehicleCategory.vehicle_category == required_category,
            )
        )
        if gender_pref in ("female", "male"):
            q = q.where(Instructor.gender == InstructorGender(gender_pref))
        candidates = db.scalars(q.order_by(Instructor.id.asc())).all()
        instructor = None
        for cand in candidates:
            if (
                _instructor_covers_shift(db, cand.id, local_start, local_end)
                and not _instructor_has_leave(db, cand.id, start_utc, end_utc)
                and not _instructor_has_booking_conflict(
                    db, cand.id, start_utc, end_utc, exclude_booking_id=exclude_booking_id
                )
            ):
                instructor = db.scalar(
                    select(Instructor)
                    .where(Instructor.id == cand.id)
                    .with_for_update()
                )
                break
        if not instructor:
            raise HTTPException(
                409, "No eligible instructor is available for the requested slot"
            )

    if vehicle_id is not None:
        vehicle = db.scalar(
            select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update()
        )
        if not vehicle:
            raise HTTPException(404, "Vehicle not found")
        _validate_vehicle_eligible(
            db,
            vehicle=vehicle,
            required_category=required_category,
            start_utc=start_utc,
            end_utc=end_utc,
            exclude_booking_id=exclude_booking_id,
        )
    else:
        preferred_veh_id = None
        if student_id is not None:
            preferred_veh_id = db.scalar(
                select(LessonBooking.vehicle_id)
                .where(
                    LessonBooking.student_id == student_id,
                    LessonBooking.vehicle_id.is_not(None),
                    LessonBooking.status == LessonBookingStatus.COMPLETED,
                )
                .order_by(LessonBooking.start_time.desc())
                .limit(1)
            )
        vehicle = find_available_vehicle_for_slot(
            db,
            vehicle_type=required_category,
            start_time=start_utc,
            end_time=end_utc,
            preferred_vehicle_id=preferred_veh_id,
            exclude_booking_id=exclude_booking_id,
        )
        if not vehicle:
            raise HTTPException(
                409, "No available vehicle for the requested slot"
            )
        vehicle = db.scalar(
            select(Vehicle).where(Vehicle.id == vehicle.id).with_for_update()
        )

    return instructor, vehicle


def _determine_category_and_session(
    component: EnrollmentComponent,
) -> tuple[VehicleCategory, LessonSessionType, int]:
    comp_type = component.component_type
    if comp_type == CourseComponentType.DRIVING_LESSON.value:
        session_type = LessonSessionType.DRIVING_LESSON
        default_duration = 45
        category = (
            VehicleCategory(component.vehicle_type)
            if component.vehicle_type
            else VehicleCategory.DUAL_CONTROL_CAR
        )
    elif comp_type == CourseComponentType.SIMULATOR_SESSION.value:
        session_type = LessonSessionType.SIMULATOR_SESSION
        default_duration = 30
        category = VehicleCategory.SIMULATOR
    elif comp_type == CourseComponentType.ROAD_SIGNS_CLASS.value:
        session_type = LessonSessionType.ROAD_SIGNS_CLASS
        default_duration = 60
        category = VehicleCategory.OTHER
    elif comp_type == CourseComponentType.THEORY_ACCESS.value:
        session_type = LessonSessionType.THEORY_CLASS
        default_duration = 60
        category = VehicleCategory.OTHER
    else:
        raise HTTPException(
            400, f"Component type '{comp_type}' is not directly bookable as a lesson"
        )
    duration = component.duration_minutes or default_duration
    return category, session_type, duration


def _schedule_reminder_notification(db: Session, booking: LessonBooking, recipient: str, recipient_user_id: int | None) -> None:
    reminder_at = booking.start_time - timedelta(hours=settings.REMINDER_LEAD_HOURS)
    now = utc_now()
    if reminder_at < now:
        reminder_at = now
    enqueue_notification(
        db,
        event_type="lesson_reminder_24h",
        recipient_user_id=recipient_user_id,
        recipient_address=recipient,
        subject=f"Lesson reminder: {booking.booking_number}",
        body=(
            f"Reminder: Your driving lesson ({booking.booking_number}) starts at "
            f"{to_business_tz(booking.start_time).strftime('%Y-%m-%d %I:%M %p %Z')}."
        ),
        payload={"booking_id": booking.id, "start_time": booking.start_time.isoformat()},
        scheduled_for=reminder_at,
        idempotency_key=f"lesson_reminder_24h:{booking.id}:{int(booking.start_time.timestamp())}",
    )


def create_shift(db: Session, data: ShiftCreate, actor_user: User) -> InstructorShift:
    instructor = db.get(Instructor, data.instructor_id)
    if not instructor:
        raise HTTPException(404, "Instructor not found")
    if (
        data.start_time < time(settings.OPERATING_START_HOUR, 0)
        or data.end_time > time(settings.OPERATING_END_HOUR, 0)
    ):
        raise HTTPException(
            422,
            f"Shifts must fall within {settings.OPERATING_START_HOUR:02d}:00 - {settings.OPERATING_END_HOUR:02d}:00",
        )

    shift = InstructorShift(
        instructor_id=instructor.id,
        shift_type=data.shift_type,
        day_of_week=data.day_of_week,
        shift_date=data.shift_date,
        start_time=data.start_time,
        end_time=data.end_time,
        is_active=True,
    )
    db.add(shift)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_SHIFT_CREATED",
        entity_type="instructor",
        entity_id=instructor.id,
        new_values={
            "shift_id": shift.id,
            "shift_type": shift.shift_type.value,
            "day_of_week": shift.day_of_week,
            "shift_date": shift.shift_date,
        },
    )
    db.commit()
    db.refresh(shift)
    return shift


def _flag_leave_affected_bookings(
    db: Session,
    *,
    instructor_id: int,
    instructor_name: str,
    leave: InstructorLeave,
) -> list[LessonBooking]:
    """Flag conflicting bookings on leave approval and notify operations & affected learners."""
    affected = list(
        db.scalars(
            select(LessonBooking)
            .where(
                LessonBooking.instructor_id == instructor_id,
                LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
                LessonBooking.start_time < leave.end_at,
                LessonBooking.end_time > leave.start_at,
            )
            .with_for_update()
        ).all()
    )
    for b in affected:
        b.needs_reassignment = True
        enqueue_notification(
            db,
            event_type="instructor_leave_impact",
            recipient_address="ops@firstgear.com",
            subject=f"Instructor leave affects booking {b.booking_number}",
            body=(
                f"Instructor {instructor_name} is on leave during booking "
                f"{b.booking_number}. Reassign or reschedule."
            ),
            payload={"booking_id": b.id, "leave_id": leave.id},
            idempotency_key=f"leave:{leave.id}:booking:{b.id}",
        )
        if b.student_id is not None:
            student = db.get(Student, b.student_id)
            if student:
                enqueue_notification(
                    db,
                    event_type="instructor_leave_learner_notice",
                    recipient_user_id=student.user_id,
                    recipient_address=student.email or student.phone,
                    subject=f"Instructor update for lesson {b.booking_number}",
                    body=(
                        f"Instructor {instructor_name} is unavailable for lesson {b.booking_number}. "
                        f"Reception is reassigning your instructor or slot."
                    ),
                    payload={"booking_id": b.id, "leave_id": leave.id},
                    idempotency_key=f"leave:{leave.id}:booking:{b.id}:student",
                )
    return affected


def create_leave(db: Session, data: LeaveCreate, actor_user: User) -> InstructorLeave:
    instructor = db.scalar(
        select(Instructor).where(Instructor.id == data.instructor_id).with_for_update()
    )
    if not instructor:
        raise HTTPException(404, "Instructor not found")

    start_utc = ensure_utc(data.start_at, "start_at")
    end_utc = ensure_utc(data.end_at, "end_at")

    leave = InstructorLeave(
        instructor_id=instructor.id,
        leave_type=data.leave_type,
        start_at=start_utc,
        end_at=end_utc,
        status=LeaveStatus.APPROVED,
        reason=data.reason.strip(),
        approved_by_id=actor_user.id,
    )
    db.add(leave)
    db.flush()

    affected = _flag_leave_affected_bookings(
        db,
        instructor_id=instructor.id,
        instructor_name=instructor.full_name,
        leave=leave,
    )

    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_LEAVE_CREATED",
        entity_type="instructor",
        entity_id=instructor.id,
        new_values={
            "leave_id": leave.id,
            "affected_bookings": [b.id for b in affected],
        },
    )
    db.commit()
    db.refresh(leave)
    return leave


def request_instructor_leave(
    db: Session, *, data, actor_user: User
) -> InstructorLeave:
    instructor = db.scalar(
        select(Instructor).where(Instructor.user_id == actor_user.id)
    )
    if not instructor:
        raise HTTPException(404, "Instructor profile not found")

    start_utc = ensure_utc(data.start_at, "start_at")
    end_utc = ensure_utc(data.end_at, "end_at")

    leave = InstructorLeave(
        instructor_id=instructor.id,
        leave_type=data.leave_type,
        start_at=start_utc,
        end_at=end_utc,
        status=LeaveStatus.PENDING,
        reason=data.reason.strip(),
        approved_by_id=None,
    )
    db.add(leave)
    db.flush()
    enqueue_notification(
        db,
        event_type="instructor_leave_requested",
        recipient_address="ops@firstgear.com",
        subject=f"Leave request from {instructor.full_name}",
        body=f"{instructor.full_name} requested {data.leave_type.value} leave from {start_utc.isoformat()} to {end_utc.isoformat()}.",
        payload={"leave_id": leave.id, "instructor_id": instructor.id},
        idempotency_key=f"leave_req:{leave.id}",
    )
    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_LEAVE_REQUESTED",
        entity_type="instructor_leave",
        entity_id=leave.id,
    )
    db.commit()
    db.refresh(leave)
    return leave


def review_instructor_leave(
    db: Session, *, leave_id: int, approve: bool, actor_user: User
) -> InstructorLeave:
    leave = db.scalar(
        select(InstructorLeave)
        .where(InstructorLeave.id == leave_id)
        .with_for_update()
    )
    if not leave:
        raise HTTPException(404, "Leave request not found")
    if leave.status != LeaveStatus.PENDING:
        raise HTTPException(409, f"Leave is already {leave.status.value}")

    leave.status = LeaveStatus.APPROVED if approve else LeaveStatus.REJECTED
    leave.approved_by_id = actor_user.id

    if approve:
        inst = db.get(Instructor, leave.instructor_id)
        _flag_leave_affected_bookings(
            db,
            instructor_id=leave.instructor_id,
            instructor_name=inst.full_name if inst else f"Instructor #{leave.instructor_id}",
            leave=leave,
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_LEAVE_REVIEWED",
        entity_type="instructor_leave",
        entity_id=leave.id,
        new_values={"status": leave.status.value},
    )
    db.commit()
    db.refresh(leave)
    return leave


def serialize_bookings_batch(db: Session, bookings: list[LessonBooking]) -> list[dict]:
    if not bookings:
        return []
    student_ids = list({b.student_id for b in bookings if b.student_id is not None})
    lead_ids = list({b.lead_id for b in bookings if b.lead_id is not None})
    inst_ids = list({b.instructor_id for b in bookings if b.instructor_id is not None})
    veh_ids = list({b.vehicle_id for b in bookings if b.vehicle_id is not None})

    s_map = (
        dict(
            db.execute(
                select(Student.id, Student.full_name).where(Student.id.in_(student_ids))
            ).all()
        )
        if student_ids
        else {}
    )
    l_map = (
        dict(
            db.execute(
                select(Lead.id, Lead.full_name).where(Lead.id.in_(lead_ids))
            ).all()
        )
        if lead_ids
        else {}
    )
    i_map = (
        dict(
            db.execute(
                select(Instructor.id, Instructor.full_name).where(
                    Instructor.id.in_(inst_ids)
                )
            ).all()
        )
        if inst_ids
        else {}
    )
    v_map = (
        {
            vid: f"{reg} ({brand} {model})"
            for vid, reg, brand, model in db.execute(
                select(
                    Vehicle.id,
                    Vehicle.registration_number,
                    Vehicle.brand,
                    Vehicle.model,
                ).where(Vehicle.id.in_(veh_ids))
            ).all()
        }
        if veh_ids
        else {}
    )

    return [
        {
            "id": b.id,
            "booking_number": b.booking_number,
            "is_trial": b.is_trial,
            "lead_id": b.lead_id,
            "lead_name": l_map.get(b.lead_id) if b.lead_id else None,
            "student_id": b.student_id,
            "student_name": s_map.get(b.student_id) if b.student_id else None,
            "enrollment_id": b.enrollment_id,
            "enrollment_component_id": b.enrollment_component_id,
            "session_type": b.session_type,
            "instructor_id": b.instructor_id,
            "instructor_name": i_map.get(b.instructor_id) if b.instructor_id else None,
            "vehicle_id": b.vehicle_id,
            "vehicle_label": v_map.get(b.vehicle_id) if b.vehicle_id else None,
            "start_time": b.start_time,
            "end_time": b.end_time,
            "status": b.status,
            "pickup_required": b.pickup_required,
            "pickup_address": b.pickup_address,
            "preferred_instructor_gender": b.preferred_instructor_gender,
            "credit_consumed": b.credit_consumed,
            "needs_reassignment": b.needs_reassignment,
            "cancelled_at": b.cancelled_at,
            "cancellation_reason": b.cancellation_reason,
            "created_at": b.created_at,
        }
        for b in bookings
    ]


def create_holiday(db: Session, data: HolidayCreate, actor_user: User) -> SchoolHoliday:
    existing = db.scalar(
        select(SchoolHoliday).where(SchoolHoliday.holiday_date == data.holiday_date)
    )
    if existing:
        raise HTTPException(409, "Holiday already configured for this date")
    holiday = SchoolHoliday(
        holiday_date=data.holiday_date,
        name=data.name.strip(),
        is_closed=data.is_closed,
    )
    db.add(holiday)
    db.commit()
    db.refresh(holiday)
    return holiday


def get_available_slots(
    db: Session,
    *,
    target_date: date,
    duration_minutes: int,
    vehicle_category: VehicleCategory,
    gender_preference: str | None = None,
    instructor_id: int | None = None,
    vehicle_id: int | None = None,
    slot_step_minutes: int = 30,
) -> list[dict]:
    holiday = db.scalar(
        select(SchoolHoliday).where(
            SchoolHoliday.holiday_date == target_date,
            SchoolHoliday.is_closed.is_(True),
        )
    )
    if holiday:
        return []

    tz = settings.business_tz
    day_open = datetime.combine(
        target_date, time(settings.OPERATING_START_HOUR, 0), tzinfo=tz
    )
    day_close = datetime.combine(
        target_date, time(settings.OPERATING_END_HOUR, 0), tzinfo=tz
    )

    inst_q = (
        select(Instructor)
        .join(
            InstructorVehicleCategory,
            InstructorVehicleCategory.instructor_id == Instructor.id,
        )
        .where(
            Instructor.is_active.is_(True),
            Instructor.employment_status == EmploymentStatus.ACTIVE,
            InstructorVehicleCategory.vehicle_category == vehicle_category,
        )
    )
    if instructor_id is not None:
        inst_q = inst_q.where(Instructor.id == instructor_id)
    if gender_preference in ("female", "male"):
        inst_q = inst_q.where(Instructor.gender == InstructorGender(gender_preference))
    instructors = db.scalars(inst_q.order_by(Instructor.id.asc())).all()

    veh_q = select(Vehicle).where(
        Vehicle.is_active.is_(True),
        Vehicle.availability_status == VehicleAvailabilityStatus.AVAILABLE,
        Vehicle.vehicle_type == vehicle_category,
    )
    if vehicle_id is not None:
        veh_q = veh_q.where(Vehicle.id == vehicle_id)
    vehicles = db.scalars(veh_q.order_by(Vehicle.id.asc())).all()

    if not instructors or not vehicles:
        return []

    slots = []
    cursor = day_open
    delta = timedelta(minutes=duration_minutes)
    step = timedelta(minutes=slot_step_minutes)
    while cursor + delta <= day_close:
        slot_start_utc = cursor.astimezone(timezone.utc)
        slot_end_utc = (cursor + delta).astimezone(timezone.utc)

        avail_inst_ids = [
            ins.id
            for ins in instructors
            if _instructor_covers_shift(db, ins.id, cursor, cursor + delta)
            and not _instructor_has_leave(db, ins.id, slot_start_utc, slot_end_utc)
            and not _instructor_has_booking_conflict(
                db, ins.id, slot_start_utc, slot_end_utc
            )
        ]
        avail_veh_ids = [
            veh.id
            for veh in vehicles
            if not _vehicle_has_block_or_conflict(
                db, veh.id, slot_start_utc, slot_end_utc
            )
        ]

        if avail_inst_ids and avail_veh_ids:
            slots.append(
                {
                    "start_time": slot_start_utc,
                    "end_time": slot_end_utc,
                    "available_instructor_ids": avail_inst_ids,
                    "available_vehicle_ids": avail_veh_ids,
                }
            )
        cursor += step
    return slots


def create_lesson_booking(
    db: Session, data: BookingCreate, actor_user: User
) -> LessonBooking:
    start_utc = ensure_utc(data.start_time, "start_time")

    enrollment = db.scalar(
        select(Enrollment)
        .where(Enrollment.id == data.enrollment_id)
        .with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")
    if enrollment.status != EnrollmentStatus.ACTIVE:
        raise HTTPException(
            409,
            f"Cannot book lessons for enrolment in {enrollment.status.value} state",
        )

    student = db.get(Student, enrollment.student_id)
    if not student or not student.is_active:
        raise HTTPException(404, "Active student profile not found")

    if actor_user.role == UserRole.STUDENT and student.user_id != actor_user.id:
        raise HTTPException(403, "You can only book lessons for your own enrolment")

    if data.enrollment_component_id is not None:
        comp_id = data.enrollment_component_id
    else:
        default_comp = db.scalar(
            select(EnrollmentComponent)
            .where(
                EnrollmentComponent.enrollment_id == enrollment.id,
                EnrollmentComponent.component_type
                == CourseComponentType.DRIVING_LESSON.value,
            )
            .order_by(EnrollmentComponent.id.asc())
            .limit(1)
        )
        if not default_comp:
            raise HTTPException(
                400, "Enrolment has no driving lesson component to book"
            )
        comp_id = default_comp.id

    component, balance = get_component_balance_locked(db, comp_id)
    if component.enrollment_id != enrollment.id:
        raise HTTPException(400, "Component does not belong to this enrolment")

    reserved = get_component_reserved_count(db, component.id)
    if balance - reserved < 1:
        raise HTTPException(
            409,
            "No available credits remaining for this component (purchase extra lessons first)",
        )

    required_category, session_type, duration_minutes = (
        _determine_category_and_session(component)
    )
    end_utc = start_utc + timedelta(minutes=duration_minutes)

    local_start, local_end = _validate_operating_hours(start_utc, end_utc)
    _check_not_holiday(db, local_start.date())

    # Check student overlap explicitly before DB exclusion constraint
    student_conflict = db.scalar(
        select(LessonBooking.id)
        .where(
            LessonBooking.student_id == student.id,
            LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
            LessonBooking.start_time < end_utc,
            LessonBooking.end_time > start_utc,
        )
        .limit(1)
    )
    if student_conflict:
        raise HTTPException(
            409, "Student already has another lesson in this time slot"
        )

    gender_pref = (
        data.preferred_instructor_gender.value
        if data.preferred_instructor_gender
        else (
            student.preferred_instructor_gender.value
            if student.preferred_instructor_gender != GenderPreference.ANY
            else None
        )
    )

    instructor, vehicle = _select_instructor_and_vehicle(
        db,
        instructor_id=data.instructor_id,
        vehicle_id=data.vehicle_id,
        required_category=required_category,
        gender_pref=gender_pref,
        start_utc=start_utc,
        end_utc=end_utc,
        local_start=local_start,
        local_end=local_end,
        student_id=student.id,
    )

    booking = LessonBooking(
        booking_number=f"FG-BKG-{uuid4().hex[:10].upper()}",
        is_trial=False,
        student_id=student.id,
        enrollment_id=enrollment.id,
        enrollment_component_id=component.id,
        session_type=session_type,
        instructor_id=instructor.id,
        vehicle_id=vehicle.id,
        start_time=start_utc,
        end_time=end_utc,
        status=LessonBookingStatus.SCHEDULED,
        pickup_required=data.pickup_required or student.requires_pickup,
        pickup_address=data.pickup_address or student.pickup_address,
        preferred_instructor_gender=gender_pref,
        created_by_id=actor_user.id,
    )

    try:
        db.add(booking)
        db.flush()

        db.add(
            LessonBookingEvent(
                booking_id=booking.id,
                event_type="booking_created",
                actor_user_id=actor_user.id,
                new_start_time=booking.start_time,
                new_end_time=booking.end_time,
                new_instructor_id=booking.instructor_id,
                new_vehicle_id=booking.vehicle_id,
                notes="Lesson booked",
            )
        )

        recipient = student.email or student.phone
        enqueue_notification(
            db,
            event_type="booking_confirmation",
            recipient_user_id=student.user_id,
            recipient_address=recipient,
            subject=f"Booking confirmed: {booking.booking_number}",
            body=(
                f"Your {session_type.value} ({booking.booking_number}) is confirmed for "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} with {instructor.full_name} "
                f"({vehicle.registration_number})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_confirm:{booking.id}",
        )
        _schedule_reminder_notification(db, booking, recipient, student.user_id)

        record_audit(
            db,
            actor_user=actor_user,
            action="LESSON_BOOKED",
            entity_type="lesson_booking",
            entity_id=booking.id,
            new_values={
                "booking_number": booking.booking_number,
                "student_id": student.id,
                "instructor_id": instructor.id,
                "vehicle_id": vehicle.id,
                "start_time": booking.start_time,
                "end_time": booking.end_time,
            },
        )
        db.commit()
        db.refresh(booking)
        return booking
    except IntegrityError as exc:
        db.rollback()
        if _is_exclusion_violation(exc):
            raise HTTPException(
                409,
                "Booking conflict: instructor, vehicle, or student already has an overlapping lesson",
            )
        raise HTTPException(409, "Booking could not be created due to constraint conflict")


def create_trial_lesson_booking(
    db: Session,
    *,
    lead_id: int,
    data: TrialScheduleRequest,
    actor_user: User,
) -> LessonBooking:
    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())
    if not lead:
        raise HTTPException(404, "Enquiry not found")
    if lead.status in (LeadStatus.CONVERTED, LeadStatus.LOST):
        raise HTTPException(
            409, f"Cannot schedule trial for {lead.status.value} enquiry"
        )

    start_utc = ensure_utc(data.start_time, "start_time")
    end_utc = start_utc + timedelta(minutes=data.duration_minutes)
    local_start, local_end = _validate_operating_hours(start_utc, end_utc)
    _check_not_holiday(db, local_start.date())

    if data.vehicle_type:
        required_category = VehicleCategory(data.vehicle_type)
    elif lead.vehicle_interest == VehicleInterest.TWO_WHEELER:
        required_category = VehicleCategory.SCOOTER
    else:
        required_category = VehicleCategory.DUAL_CONTROL_CAR

    instructor, vehicle = _select_instructor_and_vehicle(
        db,
        instructor_id=data.instructor_id,
        vehicle_id=data.vehicle_id,
        required_category=required_category,
        gender_pref=data.preferred_instructor_gender,
        start_utc=start_utc,
        end_utc=end_utc,
        local_start=local_start,
        local_end=local_end,
    )

    booking = LessonBooking(
        booking_number=f"FG-TRL-{uuid4().hex[:10].upper()}",
        is_trial=True,
        lead_id=lead.id,
        student_id=None,
        enrollment_id=None,
        enrollment_component_id=None,
        session_type=LessonSessionType.TRIAL_LESSON,
        instructor_id=instructor.id,
        vehicle_id=vehicle.id,
        start_time=start_utc,
        end_time=end_utc,
        status=LessonBookingStatus.SCHEDULED,
        pickup_required=data.pickup_required,
        pickup_address=data.pickup_address or lead.pickup_address,
        preferred_instructor_gender=data.preferred_instructor_gender,
        created_by_id=actor_user.id,
    )

    try:
        db.add(booking)
        db.flush()
        lead.requested_trial = True
        lead.status = LeadStatus.TRIAL_SCHEDULED

        db.add(
            LessonBookingEvent(
                booking_id=booking.id,
                event_type="trial_booking_created",
                actor_user_id=actor_user.id,
                new_start_time=booking.start_time,
                new_end_time=booking.end_time,
                new_instructor_id=booking.instructor_id,
                new_vehicle_id=booking.vehicle_id,
                notes=f"Trial lesson scheduled for lead #{lead.id}",
            )
        )
        enqueue_notification(
            db,
            event_type="trial_booking_confirmation",
            recipient_address=lead.email or lead.phone,
            subject=f"Trial lesson confirmed: {booking.booking_number}",
            body=(
                f"Your trial lesson ({booking.booking_number}) is scheduled for "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')}."
            ),
            payload={"booking_id": booking.id, "lead_id": lead.id},
            idempotency_key=f"trial_confirm:{booking.id}",
        )
        record_audit(
            db,
            actor_user=actor_user,
            action="TRIAL_LESSON_BOOKED",
            entity_type="lesson_booking",
            entity_id=booking.id,
            new_values={"lead_id": lead.id, "booking_number": booking.booking_number},
        )
        db.commit()
        db.refresh(booking)
        return booking
    except IntegrityError as exc:
        db.rollback()
        if _is_exclusion_violation(exc):
            raise HTTPException(
                409, "Instructor or vehicle already booked during this trial slot"
            )
        raise HTTPException(409, "Trial booking could not be created")


def reschedule_lesson_booking(
    db: Session,
    *,
    booking_id: int,
    data: BookingRescheduleRequest,
    actor_user: User,
) -> LessonBooking:
    booking = db.scalar(
        select(LessonBooking)
        .where(LessonBooking.id == booking_id)
        .with_for_update()
    )
    if not booking:
        raise HTTPException(404, "Booking not found")

    if actor_user.role == UserRole.STUDENT:
        student = db.get(Student, booking.student_id) if booking.student_id else None
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only reschedule your own bookings")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions to reschedule booking")

    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
    ):
        raise HTTPException(
            409,
            f"Cannot reschedule a booking in {booking.status.value} state",
        )

    duration = booking.end_time - booking.start_time
    new_start_utc = ensure_utc(data.new_start_time, "new_start_time")
    new_end_utc = new_start_utc + duration
    local_start, local_end = _validate_operating_hours(new_start_utc, new_end_utc)
    _check_not_holiday(db, local_start.date())

    if booking.student_id is not None:
        student_conflict = db.scalar(
            select(LessonBooking.id)
            .where(
                LessonBooking.student_id == booking.student_id,
                LessonBooking.id != booking.id,
                LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
                LessonBooking.start_time < new_end_utc,
                LessonBooking.end_time > new_start_utc,
            )
            .limit(1)
        )
        if student_conflict:
            raise HTTPException(
                409, "Student already has another lesson in the new slot"
            )

    if booking.enrollment_component_id:
        comp = db.get(EnrollmentComponent, booking.enrollment_component_id)
        required_category, _, _ = _determine_category_and_session(comp)
    elif booking.vehicle_id:
        curr_veh = db.get(Vehicle, booking.vehicle_id)
        required_category = curr_veh.vehicle_type if curr_veh else VehicleCategory.DUAL_CONTROL_CAR
    else:
        required_category = VehicleCategory.DUAL_CONTROL_CAR

    target_inst_id = data.instructor_id if data.instructor_id is not None else booking.instructor_id
    target_veh_id = data.vehicle_id if data.vehicle_id is not None else booking.vehicle_id

    instructor, vehicle = _select_instructor_and_vehicle(
        db,
        instructor_id=target_inst_id,
        vehicle_id=target_veh_id,
        required_category=required_category,
        gender_pref=booking.preferred_instructor_gender,
        start_utc=new_start_utc,
        end_utc=new_end_utc,
        local_start=local_start,
        local_end=local_end,
        student_id=booking.student_id,
        exclude_booking_id=booking.id,
    )

    prev_start, prev_end = booking.start_time, booking.end_time
    prev_inst, prev_veh = booking.instructor_id, booking.vehicle_id

    booking.start_time = new_start_utc
    booking.end_time = new_end_utc
    booking.instructor_id = instructor.id
    booking.vehicle_id = vehicle.id
    booking.status = LessonBookingStatus.RESCHEDULED
    booking.needs_reassignment = False

    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type="booking_rescheduled",
            actor_user_id=actor_user.id,
            previous_start_time=prev_start,
            previous_end_time=prev_end,
            new_start_time=booking.start_time,
            new_end_time=booking.end_time,
            previous_instructor_id=prev_inst,
            new_instructor_id=booking.instructor_id,
            previous_vehicle_id=prev_veh,
            new_vehicle_id=booking.vehicle_id,
            notes=data.notes or "Rescheduled",
        )
    )

    cancel_pending_notifications(db, f"lesson_reminder_24h:{booking.id}:")
    student = db.get(Student, booking.student_id) if booking.student_id else None
    recipient = (student.email or student.phone) if student else "learner"
    recipient_uid = student.user_id if student else None

    enqueue_notification(
        db,
        event_type="booking_rescheduled",
        recipient_user_id=recipient_uid,
        recipient_address=recipient,
        subject=f"Lesson rescheduled: {booking.booking_number}",
        body=(
            f"Your lesson ({booking.booking_number}) has been moved to "
            f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')}."
        ),
        payload={"booking_id": booking.id},
        idempotency_key=f"booking_resched:{booking.id}:{int(booking.start_time.timestamp())}",
    )
    _schedule_reminder_notification(db, booking, recipient, recipient_uid)

    record_audit(
        db,
        actor_user=actor_user,
        action="LESSON_RESCHEDULED",
        entity_type="lesson_booking",
        entity_id=booking.id,
        previous_values={"start_time": prev_start, "end_time": prev_end},
        new_values={"start_time": booking.start_time, "end_time": booking.end_time},
    )

    try:
        db.commit()
        db.refresh(booking)
        return booking
    except IntegrityError as exc:
        db.rollback()
        if _is_exclusion_violation(exc):
            raise HTTPException(
                409, "Rescheduled slot conflicts with an existing booking"
            )
        raise HTTPException(409, "Booking could not be rescheduled")


def cancel_lesson_booking(
    db: Session,
    *,
    booking_id: int,
    data: BookingCancelRequest,
    actor_user: User,
    cancelled_at: datetime | None = None,
) -> LessonBooking:
    booking = db.scalar(
        select(LessonBooking)
        .where(LessonBooking.id == booking_id)
        .with_for_update()
    )
    if not booking:
        raise HTTPException(404, "Booking not found")

    if actor_user.role == UserRole.STUDENT:
        student = db.get(Student, booking.student_id) if booking.student_id else None
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only cancel your own bookings")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions to cancel booking")

    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
    ):
        raise HTTPException(
            409, f"Cannot cancel a booking in {booking.status.value} state"
        )

    now = cancelled_at or utc_now()
    cutoff = timedelta(hours=settings.CANCELLATION_CUTOFF_HOURS)
    time_until_lesson = booking.start_time - now
    is_late = time_until_lesson < cutoff

    booking.cancelled_at = now
    booking.cancellation_reason = data.reason.strip()
    booking.cancelled_by_id = actor_user.id

    if is_late:
        booking.status = LessonBookingStatus.CANCELLED_LATE
        if (
            not booking.is_trial
            and booking.enrollment_id is not None
            and booking.enrollment_component_id is not None
            and not booking.credit_consumed
        ):
            ledger_entry = consume_component_credit(
                db,
                enrollment_id=booking.enrollment_id,
                enrollment_component_id=booking.enrollment_component_id,
                reason=CreditEntryReason.LATE_CANCELLATION,
                idempotency_key=f"booking:{booking.id}:consume",
                notes=f"Late cancellation (<{settings.CANCELLATION_CUTOFF_HOURS}h) for {booking.booking_number}",
                actor_user_id=actor_user.id,
            )
            booking.credit_consumed = True
            booking.credit_ledger_entry_id = ledger_entry.id
    else:
        booking.status = LessonBookingStatus.CANCELLED_EARLY

    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type=(
                "booking_cancelled_late" if is_late else "booking_cancelled_early"
            ),
            actor_user_id=actor_user.id,
            notes=booking.cancellation_reason,
        )
    )

    cancel_pending_notifications(db, f"lesson_reminder_24h:{booking.id}:")
    student = db.get(Student, booking.student_id) if booking.student_id else None
    recipient = (student.email or student.phone) if student else "learner"
    enqueue_notification(
        db,
        event_type="booking_cancelled",
        recipient_user_id=student.user_id if student else None,
        recipient_address=recipient,
        subject=f"Lesson cancelled: {booking.booking_number}",
        body=(
            f"Lesson {booking.booking_number} has been cancelled "
            f"({'late cancellation - credit consumed' if is_late else 'early cancellation - credit preserved'})."
        ),
        payload={"booking_id": booking.id, "is_late": is_late},
        idempotency_key=f"booking_cancel:{booking.id}",
    )

    record_audit(
        db,
        actor_user=actor_user,
        action="LESSON_CANCELLED",
        entity_type="lesson_booking",
        entity_id=booking.id,
        new_values={
            "status": booking.status.value,
            "credit_consumed": booking.credit_consumed,
            "reason": booking.cancellation_reason,
        },
    )
    db.commit()
    db.refresh(booking)
    return booking
