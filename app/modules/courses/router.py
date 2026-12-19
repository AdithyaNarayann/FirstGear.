from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_roles
from app.db.session import get_db
from app.modules.audit.service import record_audit
from app.modules.courses.models import Course, CourseComponent
from app.modules.courses.schemas import (
    CourseComponentCreate,
    CourseComponentResponse,
    CourseComponentUpdate,
    CourseCreate,
    CourseResponse,
    CourseUpdate,
)
from app.modules.identity.models import User, UserRole

router = APIRouter()


def serialize_courses_batch(db: Session, courses: list[Course]) -> list[dict]:
    if not courses:
        return []
    course_ids = [c.id for c in courses]
    components = db.scalars(
        select(CourseComponent)
        .where(CourseComponent.course_id.in_(course_ids))
        .order_by(CourseComponent.course_id, CourseComponent.id)
    ).all()
    by_course: dict[int, list[CourseComponent]] = defaultdict(list)
    for comp in components:
        by_course[comp.course_id].append(comp)

    return [
        {
            "id": course.id,
            "code": course.code,
            "name": course.name,
            "description": course.description,
            "price": course.price,
            "currency": course.currency,
            "pricing_model": course.pricing_model,
            "is_active": course.is_active,
            "components": by_course.get(course.id, []),
        }
        for course in courses
    ]


def serialize_course(db: Session, course: Course) -> dict:
    return serialize_courses_batch(db, [course])[0]


@router.get("/", response_model=list[CourseResponse])
def list_courses(
    active_only: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Course)
    if active_only:
        query = query.where(Course.is_active.is_(True))
    courses = db.scalars(query.order_by(Course.name)).all()
    return serialize_courses_batch(db, list(courses))


@router.get("/{course_id}", response_model=CourseResponse)
def get_course(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(404, "Course not found")
    return serialize_course(db, course)


@router.post("/", response_model=CourseResponse, status_code=201)
def create_course(
    data: CourseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    code = data.code.strip().upper()
    existing = db.scalar(select(Course).where(Course.code == code))
    if existing:
        raise HTTPException(409, "Course code already exists")

    course = Course(
        code=code,
        name=data.name.strip(),
        description=data.description,
        price=data.price,
        pricing_model=data.pricing_model,
        currency="INR",
        is_active=True,
    )

    try:
        db.add(course)
        db.flush()

        for component_data in data.components:
            db.add(
                CourseComponent(
                    course_id=course.id,
                    component_type=component_data.component_type,
                    label=component_data.label.strip(),
                    quantity=component_data.quantity,
                    duration_minutes=component_data.duration_minutes,
                    vehicle_type=component_data.vehicle_type,
                )
            )

        record_audit(
            db,
            actor_user=current_user,
            action="COURSE_CREATED",
            entity_type="course",
            entity_id=course.id,
            new_values={"code": course.code, "price": course.price},
        )
        db.commit()
        db.refresh(course)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Course could not be created")
    except Exception:
        db.rollback()
        raise

    return serialize_course(db, course)


@router.patch("/{course_id}", response_model=CourseResponse)
def update_course(
    course_id: int,
    data: CourseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    course = db.scalar(
        select(Course).where(Course.id == course_id).with_for_update()
    )
    if not course:
        raise HTTPException(404, "Course not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No changes provided")

    previous = {k: getattr(course, k) for k in updates}
    for field, value in updates.items():
        setattr(course, field, value)

    record_audit(
        db,
        actor_user=current_user,
        action="COURSE_UPDATED",
        entity_type="course",
        entity_id=course.id,
        previous_values=previous,
        new_values=updates,
    )
    db.commit()
    db.refresh(course)
    return serialize_course(db, course)


@router.post(
    "/{course_id}/components",
    response_model=CourseComponentResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_course_component(
    course_id: int,
    data: CourseComponentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    course = db.scalar(
        select(Course).where(Course.id == course_id).with_for_update()
    )
    if not course:
        raise HTTPException(404, "Course not found")

    comp = CourseComponent(
        course_id=course.id,
        component_type=data.component_type,
        label=data.label.strip(),
        quantity=data.quantity,
        duration_minutes=data.duration_minutes,
        vehicle_type=data.vehicle_type,
    )
    db.add(comp)
    db.flush()
    record_audit(
        db,
        actor_user=current_user,
        action="COURSE_COMPONENT_ADDED",
        entity_type="course",
        entity_id=course.id,
        new_values={"component_id": comp.id, "label": comp.label},
    )
    db.commit()
    db.refresh(comp)
    return comp


@router.patch(
    "/{course_id}/components/{component_id}",
    response_model=CourseComponentResponse,
)
def update_course_component(
    course_id: int,
    component_id: int,
    data: CourseComponentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    comp = db.scalar(
        select(CourseComponent)
        .where(
            CourseComponent.id == component_id,
            CourseComponent.course_id == course_id,
        )
        .with_for_update()
    )
    if not comp:
        raise HTTPException(404, "Course component not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No changes provided")

    for k, v in updates.items():
        setattr(comp, k, v.strip() if isinstance(v, str) and k == "label" else v)

    record_audit(
        db,
        actor_user=current_user,
        action="COURSE_COMPONENT_UPDATED",
        entity_type="course",
        entity_id=course_id,
        new_values={"component_id": component_id, **updates},
    )
    db.commit()
    db.refresh(comp)
    return comp


@router.delete("/{course_id}/components/{component_id}", status_code=204)
def delete_course_component(
    course_id: int,
    component_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    comp = db.scalar(
        select(CourseComponent)
        .where(
            CourseComponent.id == component_id,
            CourseComponent.course_id == course_id,
        )
        .with_for_update()
    )
    if not comp:
        raise HTTPException(404, "Course component not found")

    db.delete(comp)
    record_audit(
        db,
        actor_user=current_user,
        action="COURSE_COMPONENT_DELETED",
        entity_type="course",
        entity_id=course_id,
        previous_values={"component_id": component_id},
    )
    db.commit()
