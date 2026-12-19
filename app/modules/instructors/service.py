from collections import defaultdict
from datetime import date
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.core.timezone import local_date_range_to_utc
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import (
    EmploymentStatus,
    Instructor,
    InstructorVehicleCategory,
    VehicleCategory,
)
from app.modules.instructors.schemas import (
    InstructorCreate,
    InstructorUpdate,
)


def serialize_instructors_batch(
    db: Session,
    instructors: list[Instructor],
    *,
    include_sensitive: bool = True,
) -> list[dict]:
    if not instructors:
        return []
    inst_ids = [ins.id for ins in instructors]
    cat_rows = db.scalars(
        select(InstructorVehicleCategory)
        .where(InstructorVehicleCategory.instructor_id.in_(inst_ids))
        .order_by(InstructorVehicleCategory.id)
    ).all()
    cat_map: dict[int, list[VehicleCategory]] = defaultdict(list)
    for row in cat_rows:
        cat_map[row.instructor_id].append(row.vehicle_category)

    items = []
    for ins in instructors:
        items.append(
            {
                "id": ins.id,
                "user_id": ins.user_id,
                "employee_code": ins.employee_code,
                "full_name": ins.full_name,
                "phone": ins.phone if include_sensitive else None,
                "email": ins.email if include_sensitive else None,
                "gender": ins.gender,
                "employment_status": ins.employment_status,
                "licence_number": ins.licence_number if include_sensitive else None,
                "licence_expiry": ins.licence_expiry if include_sensitive else None,
                "experience_years": ins.experience_years,
                "joining_date": ins.joining_date,
                "compensation_model": ins.compensation_model if include_sensitive else None,
                "compensation_rate": ins.compensation_rate if include_sensitive else None,
                "is_active": ins.is_active,
                "vehicle_categories": cat_map.get(ins.id, []),
                "created_at": ins.created_at,
            }
        )
    return items


def serialize_instructor(
    db: Session, instructor: Instructor, *, include_sensitive: bool = True
) -> dict:
    return serialize_instructors_batch(
        db, [instructor], include_sensitive=include_sensitive
    )[0]


def create_instructor(
    db: Session, data: InstructorCreate, actor_user: User
) -> dict:
    normalized_email = str(data.email).strip().lower()
    existing_inst = db.scalar(
        select(Instructor).where(func.lower(Instructor.email) == normalized_email)
    )
    if existing_inst:
        raise HTTPException(409, "An instructor with this email already exists")

    user: User | None = None
    if data.user_id is not None:
        user = db.get(User, data.user_id)
        if not user or user.role != UserRole.INSTRUCTOR:
            raise HTTPException(400, "A valid INSTRUCTOR user account is required")
        if user.email.lower() != normalized_email:
            raise HTTPException(
                400, "Instructor email must match the linked user account email"
            )
    else:
        if not data.password:
            raise HTTPException(
                422,
                "Provide either user_id of an existing INSTRUCTOR user or password to create one",
            )
        existing_user = db.scalar(
            select(User).where(func.lower(User.email) == normalized_email)
        )
        if existing_user:
            raise HTTPException(409, "User account with this email already exists")
        user = User(
            email=normalized_email,
            password_hash=hash_password(data.password),
            full_name=data.full_name.strip(),
            phone=data.phone.strip(),
            role=UserRole.INSTRUCTOR,
            is_active=True,
        )
        db.add(user)
        db.flush()

    emp_code = (
        data.employee_code.strip().upper()
        if data.employee_code
        else f"FG-INS-{uuid4().hex[:8].upper()}"
    )

    instructor = Instructor(
        user_id=user.id,
        employee_code=emp_code,
        full_name=data.full_name.strip(),
        phone=data.phone.strip(),
        email=normalized_email,
        gender=data.gender,
        employment_status=EmploymentStatus.ACTIVE,
        licence_number=data.licence_number.strip().upper(),
        licence_expiry=data.licence_expiry,
        experience_years=data.experience_years,
        joining_date=data.joining_date,
        compensation_model=data.compensation_model,
        compensation_rate=data.compensation_rate.quantize(Decimal("0.01")),
        is_active=True,
    )

    try:
        db.add(instructor)
        db.flush()

        unique_categories = list(dict.fromkeys(data.vehicle_categories))
        for category in unique_categories:
            db.add(
                InstructorVehicleCategory(
                    instructor_id=instructor.id,
                    vehicle_category=category,
                )
            )

        record_audit(
            db,
            actor_user=actor_user,
            action="INSTRUCTOR_CREATED",
            entity_type="instructor",
            entity_id=instructor.id,
            new_values={
                "employee_code": instructor.employee_code,
                "full_name": instructor.full_name,
                "categories": [c.value for c in unique_categories],
            },
        )
        db.commit()
        db.refresh(instructor)
        return serialize_instructor(db, instructor, include_sensitive=True)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "Instructor could not be created (duplicate user, email, or employee code)"
        )


def update_instructor(
    db: Session, instructor_id: int, data: InstructorUpdate, actor_user: User
) -> dict:
    instructor = db.scalar(
        select(Instructor).where(Instructor.id == instructor_id).with_for_update()
    )
    if not instructor:
        raise HTTPException(404, "Instructor not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    previous = {k: getattr(instructor, k) for k in updates}
    for k, v in updates.items():
        if k == "full_name" and v is not None:
            v = v.strip()
        elif k == "phone" and v is not None:
            v = v.strip()
        elif k == "licence_number" and v is not None:
            v = v.strip().upper()
        elif k == "compensation_rate" and v is not None:
            v = v.quantize(Decimal("0.01"))
        setattr(instructor, k, v)

    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_UPDATED",
        entity_type="instructor",
        entity_id=instructor.id,
        previous_values=previous,
        new_values=updates,
    )
    db.commit()
    db.refresh(instructor)
    return serialize_instructor(db, instructor, include_sensitive=True)


def replace_instructor_categories(
    db: Session,
    instructor_id: int,
    categories: list[VehicleCategory],
    actor_user: User,
) -> dict:
    instructor = db.scalar(
        select(Instructor).where(Instructor.id == instructor_id).with_for_update()
    )
    if not instructor:
        raise HTTPException(404, "Instructor not found")

    existing = db.scalars(
        select(InstructorVehicleCategory).where(
            InstructorVehicleCategory.instructor_id == instructor.id
        )
    ).all()
    for row in existing:
        db.delete(row)
    db.flush()

    unique_categories = list(dict.fromkeys(categories))
    for cat in unique_categories:
        db.add(
            InstructorVehicleCategory(
                instructor_id=instructor.id,
                vehicle_category=cat,
            )
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="INSTRUCTOR_CATEGORIES_UPDATED",
        entity_type="instructor",
        entity_id=instructor.id,
        new_values={"vehicle_categories": [c.value for c in unique_categories]},
    )
    db.commit()
    return serialize_instructor(db, instructor, include_sensitive=True)


def get_instructor_teaching_hours(
    db: Session,
    *,
    instructor_id: int,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    query = select(
        func.count(LessonBooking.id),
        func.coalesce(
            func.sum(
                func.extract("epoch", LessonBooking.end_time - LessonBooking.start_time)
                / 60
            ),
            0,
        ),
    ).where(
        LessonBooking.instructor_id == instructor_id,
        LessonBooking.status == LessonBookingStatus.COMPLETED,
    )

    if start_date and end_date:
        start_utc, end_utc = local_date_range_to_utc(start_date, end_date)
        query = query.where(
            LessonBooking.start_time >= start_utc,
            LessonBooking.start_time < end_utc,
        )
    elif start_date:
        start_utc, _ = local_date_range_to_utc(start_date, start_date)
        query = query.where(LessonBooking.start_time >= start_utc)
    elif end_date:
        _, end_utc = local_date_range_to_utc(end_date, end_date)
        query = query.where(LessonBooking.start_time < end_utc)

    count_val, mins_val = db.execute(query).one()
    total_minutes = int(round(float(mins_val or 0)))
    total_hours = (Decimal(total_minutes) / Decimal("60")).quantize(
        Decimal("0.01")
    )
    return {
        "instructor_id": instructor_id,
        "completed_lessons": int(count_val or 0),
        "total_minutes": total_minutes,
        "total_hours": total_hours,
    }
