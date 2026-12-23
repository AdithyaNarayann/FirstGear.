from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.core.timezone import local_date_bounds_to_utc, local_date_range_to_utc
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import Instructor, VehicleCategory
from app.modules.scheduling.models import (
    Classroom,
    InstructorLeave,
    InstructorShift,
    LessonBooking,
    LessonBookingEvent,
    LessonBookingStatus,
    LessonSessionType,
    SchoolHoliday,
)
from app.modules.scheduling.schemas import (
    AvailableSlotItem,
    BookingCancelRequest,
    BookingContextResponse,
    BookingCreate,
    BookingEventResponse,
    BookingListResponse,
    BookingPickupUpdate,
    BookingReassignRequest,
    BookingRescheduleRequest,
    BookingResponse,
    ClassroomCreate,
    ClassroomResponse,
    ClassroomUpdate,
    HolidayCreate,
    HolidayResponse,
    InstructorLeaveSelfRequest,
    LeaveCreate,
    LeaveResponse,
    LeaveReviewRequest,
    ShiftCreate,
    ShiftResponse,
    ShiftUpdate,
)
from app.modules.scheduling.service import (
    cancel_lesson_booking,
    create_classroom,
    create_holiday,
    create_leave,
    create_lesson_booking,
    create_shift,
    deactivate_shift,
    delete_holiday,
    get_available_slots,
    get_booking_context,
    reassign_lesson_booking,
    request_instructor_leave,
    reschedule_lesson_booking,
    review_instructor_leave,
    serialize_bookings_batch,
    update_booking_pickup,
    update_classroom,
    update_shift,
)
from app.modules.students.models import Guardian, Student, StudentGuardian

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


def _visible_bookings_query(db: Session, user: User):
    query = select(LessonBooking)
    if user.role in STAFF_ROLES:
        return query
    if user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(select(Instructor).where(Instructor.user_id == user.id))
        if not inst:
            return query.where(LessonBooking.id == -1)
        return query.where(LessonBooking.instructor_id == inst.id)
    if user.role == UserRole.STUDENT:
        return query.join(Student, Student.id == LessonBooking.student_id).where(
            Student.user_id == user.id
        )
    if user.role == UserRole.PARENT:
        return (
            query.join(Student, Student.id == LessonBooking.student_id)
            .join(StudentGuardian, StudentGuardian.student_id == Student.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                Guardian.user_id == user.id,
                StudentGuardian.can_view_bookings.is_(True),
            )
            .distinct()
        )
    raise HTTPException(403, "Insufficient permissions")


# --------------------------------------------------
# SHIFTS, LEAVES & HOLIDAYS
# --------------------------------------------------


@router.post("/shifts", response_model=ShiftResponse, status_code=201)
def add_shift(
    data: ShiftCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_shift(db, data, current_user)


@router.get("/shifts", response_model=list[ShiftResponse])
def list_shifts(
    instructor_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(InstructorShift).where(InstructorShift.is_active.is_(True))
    if instructor_id is not None:
        query = query.where(InstructorShift.instructor_id == instructor_id)
    return db.scalars(
        query.order_by(InstructorShift.instructor_id.asc(), InstructorShift.day_of_week.asc())
    ).all()


@router.patch("/shifts/{shift_id}", response_model=ShiftResponse)
def patch_shift(
    shift_id: int,
    data: ShiftUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return update_shift(db, shift_id, data, current_user)


@router.delete("/shifts/{shift_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_shift(
    shift_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    deactivate_shift(db, shift_id, current_user)


@router.get("/classrooms", response_model=list[ClassroomResponse])
def list_classrooms(
    include_inactive: bool = False,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Classroom)
    if not include_inactive:
        query = query.where(Classroom.is_active.is_(True))
    return db.scalars(query.order_by(Classroom.id.asc())).all()


@router.post("/classrooms", response_model=ClassroomResponse, status_code=201)
def add_classroom(
    data: ClassroomCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_classroom(db, data, current_user)


@router.patch("/classrooms/{classroom_id}", response_model=ClassroomResponse)
def patch_classroom(
    classroom_id: int,
    data: ClassroomUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return update_classroom(db, classroom_id, data, current_user)


@router.post("/leaves", response_model=LeaveResponse, status_code=201)
def add_leave(
    data: LeaveCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_leave(db, data, current_user)


@router.post("/leaves/request", response_model=LeaveResponse, status_code=201)
def submit_leave_request(
    data: InstructorLeaveSelfRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR)),
):
    return request_instructor_leave(db, data=data, actor_user=current_user)


@router.patch("/leaves/{leave_id}/review", response_model=LeaveResponse)
def review_leave_request(
    leave_id: int,
    data: LeaveReviewRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return review_instructor_leave(
        db, leave_id=leave_id, approve=data.approve, actor_user=current_user
    )


@router.get("/leaves", response_model=list[LeaveResponse])
def list_leaves(
    instructor_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    query = select(InstructorLeave)
    if current_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(
            select(Instructor).where(Instructor.user_id == current_user.id)
        )
        if not inst:
            return []
        query = query.where(InstructorLeave.instructor_id == inst.id)
    elif instructor_id is not None:
        query = query.where(InstructorLeave.instructor_id == instructor_id)
    return db.scalars(query.order_by(InstructorLeave.start_at.desc())).all()


@router.post("/holidays", response_model=HolidayResponse, status_code=201)
def add_holiday(
    data: HolidayCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return create_holiday(db, data, current_user)


@router.get("/holidays", response_model=list[HolidayResponse])
def list_holidays(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return db.scalars(
        select(SchoolHoliday).order_by(SchoolHoliday.holiday_date.asc())
    ).all()


@router.delete("/holidays/{holiday_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_holiday(
    holiday_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    delete_holiday(db, holiday_id, current_user)


# --------------------------------------------------
# AVAILABILITY & BOOKINGS
# --------------------------------------------------


@router.get("/available-slots", response_model=list[AvailableSlotItem])
def available_slots(
    target_date: date,
    duration_minutes: int = Query(default=45, ge=15, le=120),
    vehicle_category: VehicleCategory = VehicleCategory.DUAL_CONTROL_CAR,
    session_type: LessonSessionType | None = None,
    classroom_id: int | None = None,
    gender_preference: str | None = None,
    instructor_id: int | None = None,
    vehicle_id: int | None = None,
    pickup_required: bool = False,
    slot_step_minutes: int = Query(default=30, ge=15, le=60),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_available_slots(
        db,
        target_date=target_date,
        duration_minutes=duration_minutes,
        vehicle_category=vehicle_category,
        session_type=session_type,
        classroom_id=classroom_id,
        gender_preference=gender_preference,
        instructor_id=instructor_id,
        vehicle_id=vehicle_id,
        pickup_required=pickup_required,
        slot_step_minutes=slot_step_minutes,
    )


@router.post(
    "/bookings",
    response_model=BookingResponse,
    status_code=status.HTTP_201_CREATED,
)
def book_lesson(
    data: BookingCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    booking = create_lesson_booking(db, data, current_user)
    return serialize_bookings_batch(db, [booking])[0]


@router.get("/bookings", response_model=BookingListResponse)
def list_bookings(
    student_id: int | None = None,
    instructor_id: int | None = None,
    vehicle_id: int | None = None,
    booking_status: LessonBookingStatus | None = None,
    needs_reassignment: bool | None = None,
    target_date: date | None = Query(default=None, alias="date"),
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = _visible_bookings_query(db, current_user)
    if student_id is not None:
        query = query.where(LessonBooking.student_id == student_id)
    if instructor_id is not None:
        query = query.where(LessonBooking.instructor_id == instructor_id)
    if vehicle_id is not None:
        query = query.where(LessonBooking.vehicle_id == vehicle_id)
    if booking_status is not None:
        query = query.where(LessonBooking.status == booking_status)
    if needs_reassignment is not None:
        query = query.where(LessonBooking.needs_reassignment.is_(needs_reassignment))
    if target_date is not None:
        d_start, d_end = local_date_bounds_to_utc(target_date)
        query = query.where(
            LessonBooking.start_time >= d_start,
            LessonBooking.start_time < d_end,
        )
    elif start_date is not None or end_date is not None:
        s_d = start_date or end_date
        e_d = end_date or start_date
        assert s_d is not None and e_d is not None
        if e_d < s_d:
            raise HTTPException(422, "end_date must be on or after start_date")
        r_start, r_end = local_date_range_to_utc(s_d, e_d)
        query = query.where(
            LessonBooking.start_time >= r_start,
            LessonBooking.start_time < r_end,
        )

    query = query.order_by(LessonBooking.start_time.desc(), LessonBooking.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": serialize_bookings_batch(db, items),
    }


@router.get("/bookings/{booking_id}", response_model=BookingResponse)
def get_booking(
    booking_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    booking = db.scalar(
        _visible_bookings_query(db, current_user).where(LessonBooking.id == booking_id)
    )
    if not booking:
        raise HTTPException(404, "Booking not found")
    return serialize_bookings_batch(db, [booking])[0]


@router.get("/bookings/{booking_id}/context", response_model=BookingContextResponse)
def booking_context(
    booking_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_booking_context(db, booking_id=booking_id, actor_user=current_user)


@router.get("/bookings/{booking_id}/events", response_model=list[BookingEventResponse])
def get_booking_events(
    booking_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    booking = db.scalar(
        _visible_bookings_query(db, current_user).where(LessonBooking.id == booking_id)
    )
    if not booking:
        raise HTTPException(404, "Booking not found")
    return db.scalars(
        select(LessonBookingEvent)
        .where(LessonBookingEvent.booking_id == booking.id)
        .order_by(LessonBookingEvent.created_at.asc(), LessonBookingEvent.id.asc())
    ).all()


@router.patch("/bookings/{booking_id}/reschedule", response_model=BookingResponse)
def reschedule_booking(
    booking_id: int,
    data: BookingRescheduleRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    booking = reschedule_lesson_booking(
        db, booking_id=booking_id, data=data, actor_user=current_user
    )
    return serialize_bookings_batch(db, [booking])[0]


@router.post("/bookings/{booking_id}/reassign", response_model=BookingResponse)
def reassign_booking(
    booking_id: int,
    data: BookingReassignRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    booking = reassign_lesson_booking(
        db, booking_id=booking_id, data=data, actor_user=current_user
    )
    return serialize_bookings_batch(db, [booking])[0]


@router.patch("/bookings/{booking_id}/pickup", response_model=BookingResponse)
def patch_booking_pickup(
    booking_id: int,
    data: BookingPickupUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    booking = update_booking_pickup(
        db, booking_id=booking_id, data=data, actor_user=current_user
    )
    return serialize_bookings_batch(db, [booking])[0]


@router.post("/bookings/{booking_id}/cancel", response_model=BookingResponse)
def cancel_booking(
    booking_id: int,
    data: BookingCancelRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    booking = cancel_lesson_booking(
        db, booking_id=booking_id, data=data, actor_user=current_user
    )
    return serialize_bookings_batch(db, [booking])[0]
