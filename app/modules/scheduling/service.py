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
    Classroom,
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
    BookingPickupUpdate,
    BookingReassignRequest,
    BookingRescheduleRequest,
    ClassroomCreate,
    ClassroomUpdate,
    HolidayCreate,
    LeaveCreate,
    ShiftCreate,
    ShiftUpdate,
)
from app.modules.students.models import GenderPreference, Student

CLASSROOM_SESSION_TYPES = (
    LessonSessionType.ROAD_SIGNS_CLASS,
    LessonSessionType.THEORY_CLASS,
)
PICKUP_SESSION_TYPES = (
    LessonSessionType.DRIVING_LESSON,
    LessonSessionType.TRIAL_LESSON,
)

ACTIVE_BOOKING_STATUSES = (
    LessonBookingStatus.SCHEDULED,
    LessonBookingStatus.RESCHEDULED,
    LessonBookingStatus.IN_PROGRESS,
)


def _get_school_policy(db: Session | None):
    if db is not None:
        from app.modules.settings.service import get_school_settings

        return get_school_settings(db)
    return None


def _enqueue_instructor_booking_notice(
    db: Session,
    *,
    instructor: Instructor | None,
    event_type: str,
    subject: str,
    body: str,
    payload: dict,
    idempotency_key: str,
) -> None:
    if not instructor:
        return
    addr = instructor.email or instructor.phone
    if not addr:
        return
    enqueue_notification(
        db,
        event_type=event_type,
        recipient_user_id=instructor.user_id,
        recipient_address=addr,
        subject=subject,
        body=body,
        payload=payload,
        idempotency_key=idempotency_key,
    )


def _is_exclusion_violation(exc: IntegrityError) -> bool:
    orig = getattr(exc, "orig", None)
    if isinstance(orig, psycopg.errors.ExclusionViolation):
        return True
    sqlstate = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
    return sqlstate == "23P01" or "exclusion violation" in str(orig or "").lower()


def _validate_operating_hours(
    start_utc: datetime, end_utc: datetime, db: Session | None = None
) -> tuple[datetime, datetime]:
    policy = _get_school_policy(db)
    start_hr = policy.operating_start_hour if policy else settings.OPERATING_START_HOUR
    end_hr = policy.operating_end_hour if policy else settings.OPERATING_END_HOUR
    local_start = to_business_tz(start_utc)
    local_end = to_business_tz(end_utc)
    open_time = time(start_hr, 0)
    close_time = time(end_hr, 0)

    if local_start.date() != local_end.date():
        raise HTTPException(
            422,
            f"Lesson must start and end within operating hours ({open_time.strftime('%H:%M')} - {close_time.strftime('%H:%M')} {settings.BUSINESS_TIMEZONE})",
        )
    if local_start.time() < open_time or (end_hr < 24 and local_end.time() > close_time):
        raise HTTPException(
            422,
            f"Lessons must be scheduled between {start_hr:02d}:00 and {end_hr:02d}:00 {settings.BUSINESS_TIMEZONE}",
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


def _compute_effective_start(
    start_utc: datetime,
    session_type: LessonSessionType,
    pickup_required: bool,
    pickup_buffer_minutes: int | None = None,
) -> tuple[int, datetime]:
    """Compute pickup travel buffer minutes and effective reservation start timestamp."""
    if pickup_required and session_type in PICKUP_SESSION_TYPES:
        raw_buf = (
            pickup_buffer_minutes
            if pickup_buffer_minutes is not None
            else settings.PICKUP_BUFFER_MINUTES
        )
        buf = max(0, raw_buf)
        return buf, start_utc - timedelta(minutes=buf)
    return 0, start_utc


def _instructor_has_booking_conflict(
    db: Session,
    instructor_id: int,
    start_utc: datetime,
    end_utc: datetime,
    exclude_booking_id: int | None = None,
    classroom_batch_match: tuple[int, LessonSessionType, datetime, datetime] | None = None,
) -> bool:
    query = select(LessonBooking).where(
        LessonBooking.instructor_id == instructor_id,
        LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
        LessonBooking.effective_start_time < end_utc,
        LessonBooking.end_time > start_utc,
    )
    if exclude_booking_id is not None:
        query = query.where(LessonBooking.id != exclude_booking_id)
    overlapping = db.scalars(query).all()
    if not overlapping:
        return False
    if classroom_batch_match is None:
        return True
    c_id, s_type, batch_start, batch_end = classroom_batch_match
    for b in overlapping:
        if not (
            b.classroom_id == c_id
            and b.session_type == s_type
            and b.start_time == batch_start
            and b.end_time == batch_end
        ):
            return True
    return False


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
        LessonBooking.effective_start_time < end_utc,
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
    classroom_batch_match: tuple[int, LessonSessionType, datetime, datetime] | None = None,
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
        db,
        instructor.id,
        start_utc,
        end_utc,
        exclude_booking_id=exclude_booking_id,
        classroom_batch_match=classroom_batch_match,
    ):
        raise HTTPException(
            409,
            "Instructor has a conflicting lesson or travel buffer overlap in this time slot",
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
            409,
            "Vehicle already has a reservation, pickup travel buffer, or availability block in this slot",
        )


def _classroom_batch_state(
    db: Session,
    classroom: Classroom,
    session_type: LessonSessionType,
    start_utc: datetime,
    end_utc: datetime,
    *,
    instructor_id: int | None = None,
    exclude_booking_id: int | None = None,
) -> tuple[bool, int | None, int]:
    """Return (available, locked_batch_instructor_id, current_enrolled_count)."""
    if not classroom.is_active:
        return False, None, 0

    query = select(LessonBooking).where(
        LessonBooking.classroom_id == classroom.id,
        LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
        LessonBooking.start_time < end_utc,
        LessonBooking.end_time > start_utc,
    )
    if exclude_booking_id is not None:
        query = query.where(LessonBooking.id != exclude_booking_id)
    overlapping = db.scalars(query).all()
    if not overlapping:
        return True, instructor_id, 0

    batch_instructor_id = overlapping[0].instructor_id
    for b in overlapping:
        if (
            b.session_type != session_type
            or b.start_time != start_utc
            or b.end_time != end_utc
            or b.instructor_id != batch_instructor_id
        ):
            return False, None, len(overlapping)

    if instructor_id is not None and batch_instructor_id != instructor_id:
        return False, None, len(overlapping)

    if len(overlapping) >= classroom.capacity:
        return False, None, len(overlapping)

    return True, batch_instructor_id, len(overlapping)


def _select_instructor_and_classroom(
    db: Session,
    *,
    instructor_id: int | None,
    classroom_id: int | None,
    session_type: LessonSessionType,
    gender_pref: str | None,
    start_utc: datetime,
    end_utc: datetime,
    local_start: datetime,
    local_end: datetime,
    exclude_booking_id: int | None = None,
) -> tuple[Instructor, Classroom]:
    c_query = select(Classroom).where(Classroom.is_active.is_(True))
    if classroom_id is not None:
        c_query = c_query.where(Classroom.id == classroom_id)
    classrooms = db.scalars(c_query.order_by(Classroom.id.asc())).all()
    if classroom_id is not None and not classrooms:
        raise HTTPException(404, "Active classroom not found")
    if not classrooms:
        raise HTTPException(409, "No active classrooms configured for theory sessions")

    if instructor_id is not None:
        instructors = [db.get(Instructor, instructor_id)]
        if not instructors[0]:
            raise HTTPException(404, "Instructor not found")
    else:
        iq = (
            select(Instructor)
            .join(
                InstructorVehicleCategory,
                InstructorVehicleCategory.instructor_id == Instructor.id,
            )
            .where(
                Instructor.is_active.is_(True),
                Instructor.employment_status == EmploymentStatus.ACTIVE,
                InstructorVehicleCategory.vehicle_category == VehicleCategory.OTHER,
            )
        )
        if gender_pref in ("female", "male"):
            iq = iq.where(Instructor.gender == InstructorGender(gender_pref))
        instructors = db.scalars(iq.order_by(Instructor.id.asc())).all()

    # Pass 1: prefer matching open batch already running in a classroom, then any free classroom.
    candidate_pairs: list[tuple[int, Classroom, int | None]] = []
    for room in classrooms:
        ok, batch_inst_id, enrolled = _classroom_batch_state(
            db,
            room,
            session_type,
            start_utc,
            end_utc,
            instructor_id=instructor_id,
            exclude_booking_id=exclude_booking_id,
        )
        if ok:
            priority = 0 if enrolled > 0 else 1
            candidate_pairs.append((priority, room, batch_inst_id))
    candidate_pairs.sort(key=lambda item: (item[0], item[1].id))

    for _, room, batch_inst_id in candidate_pairs:
        target_instructors = (
            [inst for inst in instructors if inst and inst.id == batch_inst_id]
            if batch_inst_id is not None
            else instructors
        )
        for cand in target_instructors:
            if not cand:
                continue
            try:
                _validate_instructor_eligible(
                    db,
                    instructor=cand,
                    required_category=VehicleCategory.OTHER,
                    gender_pref=gender_pref,
                    start_utc=start_utc,
                    end_utc=end_utc,
                    local_start=local_start,
                    local_end=local_end,
                    exclude_booking_id=exclude_booking_id,
                    classroom_batch_match=(room.id, session_type, start_utc, end_utc),
                )
            except HTTPException:
                if instructor_id is not None and classroom_id is not None:
                    raise
                continue
            locked_inst = db.scalar(
                select(Instructor).where(Instructor.id == cand.id).with_for_update()
            )
            locked_room = db.scalar(
                select(Classroom).where(Classroom.id == room.id).with_for_update()
            )
            return locked_inst, locked_room

    raise HTTPException(
        409,
        "No classroom capacity and qualified instructor are available for this session slot",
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
    policy = _get_school_policy(db)
    lead_hours = policy.reminder_lead_hours if policy else settings.REMINDER_LEAD_HOURS
    reminder_at = booking.start_time - timedelta(hours=lead_hours)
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


def update_shift(
    db: Session, shift_id: int, data: ShiftUpdate, actor_user: User
) -> InstructorShift:
    shift = db.scalar(
        select(InstructorShift)
        .where(InstructorShift.id == shift_id)
        .with_for_update()
    )
    if not shift:
        raise HTTPException(404, "Shift not found")

    prev = {
        "shift_type": shift.shift_type.value,
        "day_of_week": shift.day_of_week,
        "shift_date": shift.shift_date,
        "start_time": shift.start_time.isoformat(),
        "end_time": shift.end_time.isoformat(),
        "is_active": shift.is_active,
    }
    updates = data.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(shift, k, v)

    if shift.end_time <= shift.start_time:
        raise HTTPException(422, "end_time must be after start_time")
    if shift.day_of_week is None and shift.shift_date is None:
        raise HTTPException(422, "Provide either day_of_week or shift_date")
    if (
        shift.start_time < time(settings.OPERATING_START_HOUR, 0)
        or shift.end_time > time(settings.OPERATING_END_HOUR, 0)
    ):
        raise HTTPException(
            422,
            f"Shifts must fall within {settings.OPERATING_START_HOUR:02d}:00 - {settings.OPERATING_END_HOUR:02d}:00",
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_SHIFT_UPDATED",
        entity_type="instructor",
        entity_id=shift.instructor_id,
        previous_values=prev,
        new_values=updates,
    )
    db.commit()
    db.refresh(shift)
    return shift


def deactivate_shift(db: Session, shift_id: int, actor_user: User) -> None:
    shift = db.scalar(
        select(InstructorShift)
        .where(InstructorShift.id == shift_id)
        .with_for_update()
    )
    if not shift:
        raise HTTPException(404, "Shift not found")
    shift.is_active = False
    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_SHIFT_DEACTIVATED",
        entity_type="instructor",
        entity_id=shift.instructor_id,
        new_values={"shift_id": shift.id},
    )
    db.commit()


def create_classroom(
    db: Session, data: ClassroomCreate, actor_user: User
) -> Classroom:
    code = data.code.strip().upper()
    existing = db.scalar(select(Classroom).where(Classroom.code == code))
    if existing:
        raise HTTPException(409, f"Classroom code '{code}' already exists")
    classroom = Classroom(
        code=code,
        name=data.name.strip(),
        capacity=data.capacity,
        location=data.location.strip() if data.location else None,
        notes=data.notes,
        is_active=True,
    )
    db.add(classroom)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="CLASSROOM_CREATED",
        entity_type="classroom",
        entity_id=classroom.id,
        new_values={"code": classroom.code, "capacity": classroom.capacity},
    )
    db.commit()
    db.refresh(classroom)
    return classroom


def update_classroom(
    db: Session, classroom_id: int, data: ClassroomUpdate, actor_user: User
) -> Classroom:
    classroom = db.scalar(
        select(Classroom).where(Classroom.id == classroom_id).with_for_update()
    )
    if not classroom:
        raise HTTPException(404, "Classroom not found")
    updates = data.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(classroom, k, v)
    record_audit(
        db,
        actor_user=actor_user,
        action="CLASSROOM_UPDATED",
        entity_type="classroom",
        entity_id=classroom.id,
        new_values=updates,
    )
    db.commit()
    db.refresh(classroom)
    return classroom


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
                LessonBooking.effective_start_time < leave.end_at,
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
    room_ids = list({b.classroom_id for b in bookings if b.classroom_id is not None})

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
    c_map = (
        {
            cid: f"{code} ({name})"
            for cid, code, name in db.execute(
                select(Classroom.id, Classroom.code, Classroom.name).where(
                    Classroom.id.in_(room_ids)
                )
            ).all()
        }
        if room_ids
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
            "classroom_id": b.classroom_id,
            "classroom_label": c_map.get(b.classroom_id) if b.classroom_id else None,
            "pickup_buffer_minutes": b.pickup_buffer_minutes,
            "effective_start_time": b.effective_start_time,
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


def delete_holiday(db: Session, holiday_id: int, actor_user: User) -> None:
    holiday = db.get(SchoolHoliday, holiday_id)
    if not holiday:
        raise HTTPException(404, "Holiday not found")
    record_audit(
        db,
        actor_user=actor_user,
        action="SCHOOL_HOLIDAY_DELETED",
        entity_type="school_holiday",
        entity_id=holiday.id,
        previous_values={
            "holiday_date": holiday.holiday_date,
            "name": holiday.name,
        },
    )
    db.delete(holiday)
    db.commit()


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
    session_type: LessonSessionType | None = None,
    classroom_id: int | None = None,
    gender_preference: str | None = None,
    instructor_id: int | None = None,
    vehicle_id: int | None = None,
    pickup_required: bool = False,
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

    policy = _get_school_policy(db)
    op_start = policy.operating_start_hour if policy else settings.OPERATING_START_HOUR
    op_end = policy.operating_end_hour if policy else settings.OPERATING_END_HOUR
    pickup_buf_cfg = policy.pickup_buffer_minutes if policy else settings.PICKUP_BUFFER_MINUTES

    tz = settings.business_tz
    day_open = datetime.combine(
        target_date, time(op_start, 0), tzinfo=tz
    )
    day_close = (
        datetime.combine(target_date + timedelta(days=1), time(0, 0), tzinfo=tz)
        if op_end == 24
        else datetime.combine(target_date, time(op_end, 0), tzinfo=tz)
    )

    is_classroom = (
        session_type in CLASSROOM_SESSION_TYPES
        or (session_type is None and vehicle_category == VehicleCategory.OTHER)
    )
    required_inst_cat = VehicleCategory.OTHER if is_classroom else vehicle_category
    resolved_session = (
        session_type
        if session_type is not None
        else (
            LessonSessionType.THEORY_CLASS
            if is_classroom
            else LessonSessionType.DRIVING_LESSON
        )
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
            InstructorVehicleCategory.vehicle_category == required_inst_cat,
        )
    )
    if instructor_id is not None:
        inst_q = inst_q.where(Instructor.id == instructor_id)
    if gender_preference in ("female", "male"):
        inst_q = inst_q.where(Instructor.gender == InstructorGender(gender_preference))
    instructors = db.scalars(inst_q.order_by(Instructor.id.asc())).all()
    if not instructors:
        return []

    slots = []
    cursor = day_open
    delta = timedelta(minutes=duration_minutes)
    step = timedelta(minutes=slot_step_minutes)

    if is_classroom:
        c_q = select(Classroom).where(Classroom.is_active.is_(True))
        if classroom_id is not None:
            c_q = c_q.where(Classroom.id == classroom_id)
        classrooms = db.scalars(c_q.order_by(Classroom.id.asc())).all()
        if not classrooms:
            return []

        while cursor + delta <= day_close:
            slot_start_utc = cursor.astimezone(timezone.utc)
            slot_end_utc = (cursor + delta).astimezone(timezone.utc)

            avail_room_ids: list[int] = []
            avail_inst_set: set[int] = set()
            for room in classrooms:
                ok, batch_inst_id, _ = _classroom_batch_state(
                    db,
                    room,
                    resolved_session,
                    slot_start_utc,
                    slot_end_utc,
                    instructor_id=instructor_id,
                )
                if not ok:
                    continue
                room_inst_ok = False
                for ins in instructors:
                    if batch_inst_id is not None and ins.id != batch_inst_id:
                        continue
                    if (
                        _instructor_covers_shift(db, ins.id, cursor, cursor + delta)
                        and not _instructor_has_leave(
                            db, ins.id, slot_start_utc, slot_end_utc
                        )
                        and not _instructor_has_booking_conflict(
                            db,
                            ins.id,
                            slot_start_utc,
                            slot_end_utc,
                            classroom_batch_match=(
                                room.id,
                                resolved_session,
                                slot_start_utc,
                                slot_end_utc,
                            ),
                        )
                    ):
                        avail_inst_set.add(ins.id)
                        room_inst_ok = True
                if room_inst_ok:
                    avail_room_ids.append(room.id)

            if avail_inst_set and avail_room_ids:
                slots.append(
                    {
                        "start_time": slot_start_utc,
                        "end_time": slot_end_utc,
                        "available_instructor_ids": sorted(avail_inst_set),
                        "available_vehicle_ids": [],
                        "available_classroom_ids": avail_room_ids,
                    }
                )
            cursor += step
        return slots

    veh_q = select(Vehicle).where(
        Vehicle.is_active.is_(True),
        Vehicle.availability_status == VehicleAvailabilityStatus.AVAILABLE,
        Vehicle.vehicle_type == vehicle_category,
    )
    if vehicle_id is not None:
        veh_q = veh_q.where(Vehicle.id == vehicle_id)
    vehicles = db.scalars(veh_q.order_by(Vehicle.id.asc())).all()
    if not vehicles:
        return []

    while cursor + delta <= day_close:
        slot_start_utc = cursor.astimezone(timezone.utc)
        slot_end_utc = (cursor + delta).astimezone(timezone.utc)
        _, slot_eff_start_utc = _compute_effective_start(
            slot_start_utc,
            resolved_session,
            pickup_required,
            pickup_buffer_minutes=pickup_buf_cfg,
        )

        avail_inst_ids = [
            ins.id
            for ins in instructors
            if _instructor_covers_shift(db, ins.id, cursor, cursor + delta)
            and not _instructor_has_leave(db, ins.id, slot_eff_start_utc, slot_end_utc)
            and not _instructor_has_booking_conflict(
                db, ins.id, slot_eff_start_utc, slot_end_utc
            )
        ]
        avail_veh_ids = [
            veh.id
            for veh in vehicles
            if not _vehicle_has_block_or_conflict(
                db, veh.id, slot_eff_start_utc, slot_end_utc
            )
        ]

        if avail_inst_ids and avail_veh_ids:
            slots.append(
                {
                    "start_time": slot_start_utc,
                    "end_time": slot_end_utc,
                    "available_instructor_ids": avail_inst_ids,
                    "available_vehicle_ids": avail_veh_ids,
                    "available_classroom_ids": [],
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
    if enrollment.status not in (
        EnrollmentStatus.ACTIVE,
        EnrollmentStatus.COMPLETED,
    ):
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

    local_start, local_end = _validate_operating_hours(start_utc, end_utc, db=db)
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

    is_classroom = session_type in CLASSROOM_SESSION_TYPES
    if is_classroom:
        if data.vehicle_id is not None:
            raise HTTPException(
                422, "Classroom sessions must not be assigned a vehicle"
            )
        instructor, classroom = _select_instructor_and_classroom(
            db,
            instructor_id=data.instructor_id,
            classroom_id=data.classroom_id,
            session_type=session_type,
            gender_pref=gender_pref,
            start_utc=start_utc,
            end_utc=end_utc,
            local_start=local_start,
            local_end=local_end,
        )
        vehicle = None
        effective_pickup_required = False
        pickup_buffer_minutes = 0
        effective_start_utc = start_utc
        pickup_address = None
        resource_label = classroom.name
    else:
        if data.classroom_id is not None:
            raise HTTPException(
                422, "Classrooms can only be assigned to road signs or theory classes"
            )
        effective_pickup_required = (
            bool(data.pickup_required)
            if data.pickup_required is not None
            else bool(student.requires_pickup)
        )
        policy = _get_school_policy(db)
        pickup_buffer_minutes, effective_start_utc = _compute_effective_start(
            start_utc,
            session_type,
            effective_pickup_required,
            pickup_buffer_minutes=policy.pickup_buffer_minutes if policy else None,
        )
        pickup_address = data.pickup_address or student.pickup_address
        instructor, vehicle = _select_instructor_and_vehicle(
            db,
            instructor_id=data.instructor_id,
            vehicle_id=data.vehicle_id,
            required_category=required_category,
            gender_pref=gender_pref,
            start_utc=effective_start_utc,
            end_utc=end_utc,
            local_start=local_start,
            local_end=local_end,
            student_id=student.id,
        )
        classroom = None
        resource_label = vehicle.registration_number

    booking = LessonBooking(
        booking_number=f"FG-BKG-{uuid4().hex[:10].upper()}",
        is_trial=False,
        student_id=student.id,
        enrollment_id=enrollment.id,
        enrollment_component_id=component.id,
        session_type=session_type,
        instructor_id=instructor.id,
        vehicle_id=vehicle.id if vehicle else None,
        classroom_id=classroom.id if classroom else None,
        pickup_buffer_minutes=pickup_buffer_minutes,
        effective_start_time=effective_start_utc,
        start_time=start_utc,
        end_time=end_utc,
        status=LessonBookingStatus.SCHEDULED,
        pickup_required=effective_pickup_required,
        pickup_address=pickup_address,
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
                new_classroom_id=booking.classroom_id,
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
                f"({resource_label})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_confirm:{booking.id}",
        )
        _schedule_reminder_notification(db, booking, recipient, student.user_id)
        pickup_note = (
            f" | Pickup: {pickup_address or 'Required'}"
            if effective_pickup_required
            else ""
        )
        _enqueue_instructor_booking_notice(
            db,
            instructor=instructor,
            event_type="booking_confirmation_instructor",
            subject=f"New lesson assigned: {booking.booking_number}",
            body=(
                f"Assigned {session_type.value.replace('_', ' ')} ({booking.booking_number}) with "
                f"{student.full_name} at {local_start.strftime('%Y-%m-%d %I:%M %p %Z')} "
                f"({resource_label}){pickup_note}."
            ),
            payload={"booking_id": booking.id, "student_id": student.id},
            idempotency_key=f"booking_confirm_inst:{booking.id}",
        )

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
                "vehicle_id": booking.vehicle_id,
                "classroom_id": booking.classroom_id,
                "pickup_buffer_minutes": booking.pickup_buffer_minutes,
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
                "Booking conflict: instructor, vehicle, classroom, or student already has an overlapping lesson or full batch",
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
    local_start, local_end = _validate_operating_hours(start_utc, end_utc, db=db)
    _check_not_holiday(db, local_start.date())

    if data.vehicle_type:
        required_category = VehicleCategory(data.vehicle_type)
    elif lead.vehicle_interest == VehicleInterest.TWO_WHEELER:
        required_category = VehicleCategory.SCOOTER
    else:
        required_category = VehicleCategory.DUAL_CONTROL_CAR

    policy = _get_school_policy(db)
    pickup_buf, effective_start_utc = _compute_effective_start(
        start_utc,
        LessonSessionType.TRIAL_LESSON,
        bool(data.pickup_required),
        pickup_buffer_minutes=policy.pickup_buffer_minutes if policy else None,
    )

    preferred_gender = (
        data.preferred_instructor_gender
        if data.preferred_instructor_gender is not None
        else lead.preferred_instructor_gender.value
    )

    instructor, vehicle = _select_instructor_and_vehicle(
        db,
        instructor_id=data.instructor_id,
        vehicle_id=data.vehicle_id,
        required_category=required_category,
        gender_pref=preferred_gender,
        start_utc=effective_start_utc,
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
        classroom_id=None,
        pickup_buffer_minutes=pickup_buf,
        effective_start_time=effective_start_utc,
        start_time=start_utc,
        end_time=end_utc,
        status=LessonBookingStatus.SCHEDULED,
        pickup_required=data.pickup_required,
        pickup_address=data.pickup_address or lead.pickup_address,
        preferred_instructor_gender=preferred_gender,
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
        _enqueue_instructor_booking_notice(
            db,
            instructor=instructor,
            event_type="trial_booking_instructor",
            subject=f"Trial lesson assigned: {booking.booking_number}",
            body=(
                f"Trial lesson ({booking.booking_number}) with {lead.full_name} at "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} ({vehicle.registration_number})."
            ),
            payload={"booking_id": booking.id, "lead_id": lead.id},
            idempotency_key=f"trial_confirm_inst:{booking.id}",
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


def _resolve_required_category(
    db: Session, booking: LessonBooking
) -> VehicleCategory:
    if booking.enrollment_component_id:
        comp = db.get(EnrollmentComponent, booking.enrollment_component_id)
        if comp:
            required_category, _, _ = _determine_category_and_session(comp)
            return required_category
    if booking.session_type in CLASSROOM_SESSION_TYPES:
        return VehicleCategory.OTHER
    if booking.vehicle_id:
        curr_veh = db.get(Vehicle, booking.vehicle_id)
        if curr_veh:
            return curr_veh.vehicle_type
    return VehicleCategory.DUAL_CONTROL_CAR


def _apply_booking_schedule_change(
    db: Session,
    *,
    booking: LessonBooking,
    target_start_utc: datetime,
    instructor_id: int | None,
    vehicle_id: int | None,
    classroom_id: int | None,
    auto_select_vehicle: bool,
    event_type: str,
    audit_action: str,
    notes: str,
    mark_rescheduled: bool,
    actor_user: User,
) -> LessonBooking:
    duration = booking.end_time - booking.start_time
    target_end_utc = target_start_utc + duration
    local_start, local_end = _validate_operating_hours(target_start_utc, target_end_utc, db=db)
    _check_not_holiday(db, local_start.date())

    policy = _get_school_policy(db)
    _, effective_start_utc = _compute_effective_start(
        target_start_utc,
        booking.session_type,
        booking.pickup_required,
        pickup_buffer_minutes=policy.pickup_buffer_minutes if policy else None,
    )
    if booking.pickup_buffer_minutes > 0:
        effective_start_utc = target_start_utc - timedelta(
            minutes=booking.pickup_buffer_minutes
        )

    if booking.student_id is not None:
        student_conflict = db.scalar(
            select(LessonBooking.id)
            .where(
                LessonBooking.student_id == booking.student_id,
                LessonBooking.id != booking.id,
                LessonBooking.status.in_(ACTIVE_BOOKING_STATUSES),
                LessonBooking.start_time < target_end_utc,
                LessonBooking.end_time > target_start_utc,
            )
            .limit(1)
        )
        if student_conflict:
            raise HTTPException(
                409, "Student already has another lesson in the selected slot"
            )

    required_category = _resolve_required_category(db, booking)
    is_classroom = booking.session_type in CLASSROOM_SESSION_TYPES
    target_inst_id = (
        instructor_id if instructor_id is not None else booking.instructor_id
    )

    if is_classroom:
        if vehicle_id is not None:
            raise HTTPException(
                422, "Classroom sessions must not be assigned a vehicle"
            )
        target_room_id = (
            classroom_id if classroom_id is not None else booking.classroom_id
        )
        instructor, classroom = _select_instructor_and_classroom(
            db,
            instructor_id=target_inst_id,
            classroom_id=target_room_id,
            session_type=booking.session_type,
            gender_pref=booking.preferred_instructor_gender,
            start_utc=target_start_utc,
            end_utc=target_end_utc,
            local_start=local_start,
            local_end=local_end,
            exclude_booking_id=booking.id,
        )
        vehicle = None
    else:
        if classroom_id is not None:
            raise HTTPException(
                422, "Classrooms can only be assigned to road signs or theory classes"
            )
        if vehicle_id is not None:
            target_veh_id = vehicle_id
        elif auto_select_vehicle:
            target_veh_id = None
        else:
            target_veh_id = booking.vehicle_id

        instructor, vehicle = _select_instructor_and_vehicle(
            db,
            instructor_id=target_inst_id,
            vehicle_id=target_veh_id,
            required_category=required_category,
            gender_pref=booking.preferred_instructor_gender,
            start_utc=effective_start_utc,
            end_utc=target_end_utc,
            local_start=local_start,
            local_end=local_end,
            student_id=booking.student_id,
            exclude_booking_id=booking.id,
        )
        classroom = None

    prev_start, prev_end = booking.start_time, booking.end_time
    prev_inst, prev_veh, prev_room = (
        booking.instructor_id,
        booking.vehicle_id,
        booking.classroom_id,
    )
    time_changed = target_start_utc != prev_start

    booking.start_time = target_start_utc
    booking.end_time = target_end_utc
    booking.effective_start_time = effective_start_utc
    booking.instructor_id = instructor.id
    booking.vehicle_id = vehicle.id if vehicle else None
    booking.classroom_id = classroom.id if classroom else None
    if mark_rescheduled:
        booking.status = LessonBookingStatus.RESCHEDULED
    booking.needs_reassignment = False

    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type=event_type,
            actor_user_id=actor_user.id,
            previous_start_time=prev_start,
            previous_end_time=prev_end,
            new_start_time=booking.start_time,
            new_end_time=booking.end_time,
            previous_instructor_id=prev_inst,
            new_instructor_id=booking.instructor_id,
            previous_vehicle_id=prev_veh,
            new_vehicle_id=booking.vehicle_id,
            previous_classroom_id=prev_room,
            new_classroom_id=booking.classroom_id,
            notes=notes,
        )
    )

    student = db.get(Student, booking.student_id) if booking.student_id else None
    recipient = (student.email or student.phone) if student else "learner"
    recipient_uid = student.user_id if student else None
    resource_desc = (
        classroom.name if classroom else vehicle.registration_number
    )

    if time_changed:
        cancel_pending_notifications(db, f"lesson_reminder_24h:{booking.id}:")
        enqueue_notification(
            db,
            event_type="booking_rescheduled",
            recipient_user_id=recipient_uid,
            recipient_address=recipient,
            subject=f"Lesson rescheduled: {booking.booking_number}",
            body=(
                f"Your lesson ({booking.booking_number}) has been moved to "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} with {instructor.full_name} ({resource_desc})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_resched:{booking.id}:{int(booking.start_time.timestamp())}",
        )
        _schedule_reminder_notification(db, booking, recipient, recipient_uid)
        _enqueue_instructor_booking_notice(
            db,
            instructor=instructor,
            event_type="booking_rescheduled_instructor",
            subject=f"Lesson rescheduled: {booking.booking_number}",
            body=(
                f"Lesson {booking.booking_number} ({student.full_name if student else 'Learner'}) moved to "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} ({resource_desc})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_resched_inst:{booking.id}:{int(booking.start_time.timestamp())}:{instructor.id}",
        )
    else:
        enqueue_notification(
            db,
            event_type="booking_reassigned",
            recipient_user_id=recipient_uid,
            recipient_address=recipient,
            subject=f"Updated assignment for lesson {booking.booking_number}",
            body=(
                f"Your lesson ({booking.booking_number}) at "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} is now assigned to "
                f"{instructor.full_name} ({resource_desc})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_reassign:{booking.id}:{booking.instructor_id}:{booking.vehicle_id}:{booking.classroom_id}",
        )
        _enqueue_instructor_booking_notice(
            db,
            instructor=instructor,
            event_type="booking_reassigned_instructor",
            subject=f"Updated assignment: {booking.booking_number}",
            body=(
                f"You are assigned to lesson {booking.booking_number} "
                f"({student.full_name if student else 'Learner'}) at "
                f"{local_start.strftime('%Y-%m-%d %I:%M %p %Z')} ({resource_desc})."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_reassign_inst:{booking.id}:{instructor.id}:{booking.vehicle_id}:{booking.classroom_id}",
        )

    if prev_inst and prev_inst != instructor.id:
        old_inst = db.get(Instructor, prev_inst)
        _enqueue_instructor_booking_notice(
            db,
            instructor=old_inst,
            event_type="booking_unassigned_instructor",
            subject=f"Lesson reassigned: {booking.booking_number}",
            body=(
                f"Lesson {booking.booking_number} on {local_start.strftime('%Y-%m-%d %I:%M %p %Z')} "
                f"has been reassigned to {instructor.full_name}."
            ),
            payload={"booking_id": booking.id},
            idempotency_key=f"booking_unassigned_inst:{booking.id}:{prev_inst}:{instructor.id}:{int(utc_now().timestamp())}",
        )

    record_audit(
        db,
        actor_user=actor_user,
        action=audit_action,
        entity_type="lesson_booking",
        entity_id=booking.id,
        previous_values={
            "start_time": prev_start,
            "instructor_id": prev_inst,
            "vehicle_id": prev_veh,
            "classroom_id": prev_room,
        },
        new_values={
            "start_time": booking.start_time,
            "instructor_id": booking.instructor_id,
            "vehicle_id": booking.vehicle_id,
            "classroom_id": booking.classroom_id,
        },
    )

    try:
        db.commit()
        db.refresh(booking)
        return booking
    except IntegrityError as exc:
        db.rollback()
        if _is_exclusion_violation(exc):
            raise HTTPException(
                409, "Selected resource or time slot conflicts with an existing booking"
            )
        raise HTTPException(409, "Booking assignment could not be updated")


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

    new_start_utc = ensure_utc(data.new_start_time, "new_start_time")
    return _apply_booking_schedule_change(
        db,
        booking=booking,
        target_start_utc=new_start_utc,
        instructor_id=data.instructor_id,
        vehicle_id=data.vehicle_id,
        classroom_id=data.classroom_id,
        auto_select_vehicle=data.auto_select_vehicle,
        event_type="booking_rescheduled",
        audit_action="LESSON_RESCHEDULED",
        notes=data.notes or "Rescheduled",
        mark_rescheduled=True,
        actor_user=actor_user,
    )


def reassign_lesson_booking(
    db: Session,
    *,
    booking_id: int,
    data: BookingReassignRequest,
    actor_user: User,
) -> LessonBooking:
    booking = db.scalar(
        select(LessonBooking)
        .where(LessonBooking.id == booking_id)
        .with_for_update()
    )
    if not booking:
        raise HTTPException(404, "Booking not found")
    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
    ):
        raise HTTPException(
            409,
            f"Cannot reassign a booking in {booking.status.value} state",
        )
    if (
        data.instructor_id is None
        and data.vehicle_id is None
        and data.classroom_id is None
        and data.new_start_time is None
    ):
        raise HTTPException(
            422,
            "Specify a replacement vehicle, instructor, classroom, or new_start_time",
        )

    target_start_utc = (
        ensure_utc(data.new_start_time, "new_start_time")
        if data.new_start_time
        else booking.start_time
    )
    return _apply_booking_schedule_change(
        db,
        booking=booking,
        target_start_utc=target_start_utc,
        instructor_id=data.instructor_id,
        vehicle_id=data.vehicle_id,
        classroom_id=data.classroom_id,
        auto_select_vehicle=False,
        event_type="booking_reassigned",
        audit_action="BOOKING_REASSIGNED",
        notes=data.notes or "Manual resource reassignment",
        mark_rescheduled=bool(data.new_start_time),
        actor_user=actor_user,
    )


def update_booking_pickup(
    db: Session,
    *,
    booking_id: int,
    data: BookingPickupUpdate,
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
            raise HTTPException(403, "You can only update your own booking pickup")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions to update pickup")

    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
    ):
        raise HTTPException(409, "Only scheduled/rescheduled bookings can be modified")
    if booking.session_type not in PICKUP_SESSION_TYPES:
        raise HTTPException(
            422, "Pickup is only supported on driving or trial lessons"
        )

    policy = _get_school_policy(db)
    buf_mins, eff_start = _compute_effective_start(
        booking.start_time,
        booking.session_type,
        data.pickup_required,
        pickup_buffer_minutes=policy.pickup_buffer_minutes if policy else None,
    )
    if data.pickup_required and booking.instructor_id is not None:
        if _instructor_has_booking_conflict(
            db,
            booking.instructor_id,
            eff_start,
            booking.end_time,
            exclude_booking_id=booking.id,
        ):
            raise HTTPException(
                409,
                "Instructor schedule does not have room for the pickup travel buffer before this slot",
            )
    if data.pickup_required and booking.vehicle_id is not None:
        if _vehicle_has_block_or_conflict(
            db,
            booking.vehicle_id,
            eff_start,
            booking.end_time,
            exclude_booking_id=booking.id,
        ):
            raise HTTPException(
                409,
                "Vehicle schedule does not have room for the pickup travel buffer before this slot",
            )

    booking.pickup_required = data.pickup_required
    booking.pickup_address = (
        data.pickup_address.strip() if data.pickup_address else None
    )
    booking.pickup_buffer_minutes = buf_mins
    booking.effective_start_time = eff_start
    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type="pickup_updated",
            actor_user_id=actor_user.id,
            notes=(
                f"Pickup {'enabled' if data.pickup_required else 'disabled'}"
                + (f": {booking.pickup_address}" if booking.pickup_address else "")
            ),
        )
    )
    try:
        db.commit()
        db.refresh(booking)
        return booking
    except IntegrityError as exc:
        db.rollback()
        if _is_exclusion_violation(exc):
            raise HTTPException(
                409, "Pickup travel buffer overlaps an earlier lesson"
            )
        raise HTTPException(409, "Could not update pickup preferences")


def get_booking_context(
    db: Session,
    *,
    booking_id: int,
    actor_user: User,
) -> dict:
    from app.modules.lessons.models import (
        DrivingSkill,
        LessonEvaluation,
        SkillProgressRecord,
    )
    from app.modules.students.models import Guardian, StudentGuardian

    booking = db.get(LessonBooking, booking_id)
    if not booking:
        raise HTTPException(404, "Booking not found")

    if actor_user.role in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        pass
    elif actor_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(select(Instructor).where(Instructor.user_id == actor_user.id))
        if not inst or booking.instructor_id != inst.id:
            raise HTTPException(403, "You can only view context for your assigned lessons")
    elif actor_user.role == UserRole.STUDENT:
        stu = db.get(Student, booking.student_id) if booking.student_id else None
        if not stu or stu.user_id != actor_user.id:
            raise HTTPException(403, "You can only view context for your own lessons")
    elif actor_user.role == UserRole.PARENT:
        link = db.scalar(
            select(StudentGuardian)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                Guardian.user_id == actor_user.id,
                StudentGuardian.student_id == booking.student_id,
                StudentGuardian.can_view_bookings.is_(True),
            )
        )
        if not link:
            raise HTTPException(403, "Not authorised to view this booking")
    else:
        raise HTTPException(403, "Insufficient permissions")

    serialized_booking = serialize_bookings_batch(db, [booking])[0]
    student = db.get(Student, booking.student_id) if booking.student_id else None
    remaining_credits = None
    component_name = None
    if booking.enrollment_id and booking.enrollment_component_id:
        comp = db.get(EnrollmentComponent, booking.enrollment_component_id)
        if comp:
            component_name = comp.label
            _, bal = get_component_balance_locked(db, comp.id)
            reserved = get_component_reserved_count(db, comp.id)
            remaining_credits = max(0, bal - reserved)

    recent_evaluations: list[dict] = []
    skill_summaries: list[dict] = []
    if booking.student_id is not None:
        can_see_progress = actor_user.role != UserRole.PARENT or bool(
            db.scalar(
                select(StudentGuardian.id)
                .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
                .where(
                    Guardian.user_id == actor_user.id,
                    StudentGuardian.student_id == booking.student_id,
                    StudentGuardian.can_view_progress.is_(True),
                )
            )
        )
        if can_see_progress:
            evals = db.scalars(
                select(LessonEvaluation)
                .where(LessonEvaluation.student_id == booking.student_id)
                .order_by(LessonEvaluation.recorded_at.desc(), LessonEvaluation.id.desc())
                .limit(5)
            ).all()
            ev_b_ids = [e.booking_id for e in evals]
            ev_b_map = (
                dict(
                    db.execute(
                        select(LessonBooking.id, LessonBooking.booking_number).where(
                            LessonBooking.id.in_(ev_b_ids)
                        )
                    ).all()
                )
                if ev_b_ids
                else {}
            )
            recent_evaluations = [
                {
                    "booking_id": e.booking_id,
                    "booking_number": ev_b_map.get(e.booking_id),
                    "recorded_at": e.recorded_at,
                    "overall_rating": e.overall_rating,
                    "summary_notes": e.summary_notes,
                    "weak_areas": e.weak_areas,
                    "improvement_areas": e.improvement_areas,
                    "recommended_next_practice": e.recommended_next_practice,
                }
                for e in evals
            ]

            progress_rows = db.execute(
                select(
                    SkillProgressRecord,
                    DrivingSkill.name,
                    DrivingSkill.category,
                )
                .join(DrivingSkill, DrivingSkill.id == SkillProgressRecord.skill_id)
                .where(SkillProgressRecord.student_id == booking.student_id)
                .order_by(
                    SkillProgressRecord.recorded_at.desc(),
                    SkillProgressRecord.id.desc(),
                )
            ).all()
            by_skill: dict[int, dict] = {}
            for rec, skill_name, skill_cat in progress_rows:
                entry = by_skill.get(rec.skill_id)
                if entry is None:
                    by_skill[rec.skill_id] = {
                        "skill_id": rec.skill_id,
                        "skill_name": skill_name,
                        "category": skill_cat,
                        "latest_rating": rec.rating,
                        "sessions_practised": 1,
                        "weak_area_flagged": rec.weak_area_flagged,
                    }
                else:
                    entry["sessions_practised"] += 1
                    if rec.weak_area_flagged:
                        entry["weak_area_flagged"] = True
            skill_summaries = list(by_skill.values())

    return {
        "booking": serialized_booking,
        "student_id": student.id if student else None,
        "student_name": student.full_name if student else None,
        "student_phone": student.phone if student else None,
        "pickup_required": booking.pickup_required,
        "pickup_address": booking.pickup_address,
        "remaining_component_credits": remaining_credits,
        "component_name": component_name,
        "recent_evaluations": recent_evaluations,
        "skill_summaries": skill_summaries,
    }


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
    policy = _get_school_policy(db)
    cutoff_hours = (
        policy.cancellation_cutoff_hours
        if policy
        else settings.CANCELLATION_CUTOFF_HOURS
    )
    cutoff = timedelta(hours=cutoff_hours)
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
                notes=f"Late cancellation (<{cutoff_hours}h) for {booking.booking_number}",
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
    if booking.instructor_id is not None:
        inst = db.get(Instructor, booking.instructor_id)
        _enqueue_instructor_booking_notice(
            db,
            instructor=inst,
            event_type="booking_cancelled_instructor",
            subject=f"Lesson cancelled: {booking.booking_number}",
            body=(
                f"Lesson {booking.booking_number} ({student.full_name if student else 'Learner'}) "
                f"at {to_business_tz(booking.start_time).strftime('%Y-%m-%d %I:%M %p %Z')} "
                f"has been cancelled ({booking.cancellation_reason})."
            ),
            payload={"booking_id": booking.id, "is_late": is_late},
            idempotency_key=f"booking_cancel_inst:{booking.id}",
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
