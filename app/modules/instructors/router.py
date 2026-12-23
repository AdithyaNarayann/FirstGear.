from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import (
    EmploymentStatus,
    Instructor,
    InstructorGender,
    InstructorVehicleCategory,
    VehicleCategory,
)
from app.modules.instructors.schemas import (
    InstructorCategoriesUpdate,
    InstructorCreate,
    InstructorListResponse,
    InstructorResponse,
    InstructorTeachingHoursResponse,
    InstructorUpdate,
)
from app.modules.instructors.service import (
    create_instructor,
    get_instructor_teaching_hours,
    replace_instructor_categories,
    serialize_instructor,
    serialize_instructors_batch,
    update_instructor,
)

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


def _can_view_sensitive(user: User, instructor: Instructor) -> bool:
    return user.role in STAFF_ROLES or instructor.user_id == user.id


@router.post(
    "/",
    response_model=InstructorResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_instructor(
    data: InstructorCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return create_instructor(db, data, current_user)


@router.get("/", response_model=InstructorListResponse)
def list_instructors(
    q: str | None = Query(default=None, max_length=100),
    gender: InstructorGender | None = None,
    vehicle_category: VehicleCategory | None = None,
    active_only: bool = True,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Instructor)
    if active_only:
        query = query.where(Instructor.is_active.is_(True))
    if gender:
        query = query.where(Instructor.gender == gender)
    if vehicle_category:
        query = query.join(
            InstructorVehicleCategory,
            InstructorVehicleCategory.instructor_id == Instructor.id,
        ).where(InstructorVehicleCategory.vehicle_category == vehicle_category)
    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(
                Instructor.full_name.ilike(search),
                Instructor.employee_code.ilike(search),
                Instructor.phone.ilike(search),
            )
        )

    query = query.order_by(Instructor.full_name.asc(), Instructor.id.asc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    include_sensitive = current_user.role in STAFF_ROLES
    serialized = serialize_instructors_batch(
        db, items, include_sensitive=include_sensitive
    )
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": serialized,
    }


@router.get("/me")
def get_my_instructor_dashboard(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR)),
):
    from app.modules.payroll.models import InstructorPayroll
    from app.modules.scheduling.models import (
        InstructorShift,
        LessonBooking,
        LessonBookingStatus,
    )
    from app.modules.scheduling.service import serialize_bookings_batch

    instructor = db.scalar(
        select(Instructor).where(Instructor.user_id == current_user.id)
    )
    if not instructor:
        raise HTTPException(404, "Instructor profile not found for this account")

    now = utc_now()
    upcoming = db.scalars(
        select(LessonBooking)
        .where(
            LessonBooking.instructor_id == instructor.id,
            LessonBooking.start_time >= now,
            LessonBooking.status.in_(
                [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
            ),
        )
        .order_by(LessonBooking.start_time.asc())
        .limit(20)
    ).all()

    shifts = db.scalars(
        select(InstructorShift)
        .where(
            InstructorShift.instructor_id == instructor.id,
            InstructorShift.is_active.is_(True),
        )
        .order_by(InstructorShift.day_of_week.asc(), InstructorShift.start_time.asc())
    ).all()

    hours = get_instructor_teaching_hours(db, instructor_id=instructor.id)
    payrolls = db.scalars(
        select(InstructorPayroll)
        .where(InstructorPayroll.instructor_id == instructor.id)
        .order_by(InstructorPayroll.period_end.desc())
        .limit(5)
    ).all()

    return {
        "profile": serialize_instructor(db, instructor, include_sensitive=True),
        "teaching_summary": hours,
        "shifts": [
            {
                "id": s.id,
                "shift_type": s.shift_type.value,
                "day_of_week": s.day_of_week,
                "start_time": s.start_time.isoformat(),
                "end_time": s.end_time.isoformat(),
            }
            for s in shifts
        ],
        "upcoming_lessons": serialize_bookings_batch(db, upcoming),
        "recent_payrolls": [
            {
                "id": p.id,
                "payroll_number": p.payroll_number,
                "period_start": p.period_start,
                "period_end": p.period_end,
                "net_amount": str(p.net_amount),
                "status": p.status.value,
            }
            for p in payrolls
        ],
    }


@router.get("/{instructor_id}", response_model=InstructorResponse)
def get_instructor(
    instructor_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    instructor = db.get(Instructor, instructor_id)
    if not instructor:
        raise HTTPException(404, "Instructor not found")
    return serialize_instructor(
        db,
        instructor,
        include_sensitive=_can_view_sensitive(current_user, instructor),
    )


@router.patch("/{instructor_id}", response_model=InstructorResponse)
def patch_instructor(
    instructor_id: int,
    data: InstructorUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return update_instructor(db, instructor_id, data, current_user)


@router.post("/{instructor_id}/deactivate", response_model=InstructorResponse)
def deactivate_instructor(
    instructor_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    instructor = db.scalar(
        select(Instructor).where(Instructor.id == instructor_id).with_for_update()
    )
    if not instructor:
        raise HTTPException(404, "Instructor not found")
    instructor.is_active = False
    instructor.employment_status = EmploymentStatus.INACTIVE
    record_audit(
        db,
        actor_user=current_user,
        action="INSTRUCTOR_DEACTIVATED",
        entity_type="instructor",
        entity_id=instructor.id,
    )
    db.commit()
    db.refresh(instructor)
    return serialize_instructor(db, instructor, include_sensitive=True)


@router.put("/{instructor_id}/categories", response_model=InstructorResponse)
def set_categories(
    instructor_id: int,
    data: InstructorCategoriesUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return replace_instructor_categories(
        db, instructor_id, data.vehicle_categories, current_user
    )


@router.get("/{instructor_id}/lessons")
def list_instructor_lessons(
    instructor_id: int,
    upcoming_only: bool = False,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus
    from app.modules.scheduling.service import serialize_bookings_batch

    instructor = db.get(Instructor, instructor_id)
    if not instructor:
        raise HTTPException(404, "Instructor not found")
    if current_user.role not in STAFF_ROLES and instructor.user_id != current_user.id:
        raise HTTPException(403, "Not authorised to view this instructor's lessons")

    query = select(LessonBooking).where(LessonBooking.instructor_id == instructor.id)
    if upcoming_only:
        query = query.where(
            LessonBooking.start_time >= utc_now(),
            LessonBooking.status.in_(
                [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
            ),
        )
    items = db.scalars(query.order_by(LessonBooking.start_time.asc())).all()
    return serialize_bookings_batch(db, list(items))


@router.get(
    "/{instructor_id}/teaching-hours",
    response_model=InstructorTeachingHoursResponse,
)
def get_teaching_hours(
    instructor_id: int,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    instructor = db.get(Instructor, instructor_id)
    if not instructor:
        raise HTTPException(404, "Instructor not found")
    if current_user.role not in STAFF_ROLES and instructor.user_id != current_user.id:
        raise HTTPException(403, "Not authorised to view teaching hours")
    if start_date and end_date and end_date < start_date:
        raise HTTPException(422, "end_date must be on or after start_date")
    return get_instructor_teaching_hours(
        db,
        instructor_id=instructor.id,
        start_date=start_date,
        end_date=end_date,
    )
