from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.modules.admissions.models import Lead
from app.modules.fleet.models import Vehicle
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import Instructor
from app.modules.students.models import Student
from app.modules.students.service import visible_students_query

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.get("/")
def global_search(
    q: str = Query(min_length=1, max_length=100),
    limit: int = Query(default=6, ge=1, le=20),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    term = q.strip()
    if not term:
        return {"results": []}

    like = f"%{term}%"
    results: list[dict] = []

    if current_user.role in STAFF_ROLES:
        leads = db.scalars(
            select(Lead)
            .where(
                or_(
                    Lead.full_name.ilike(like),
                    Lead.phone.ilike(like),
                    Lead.email.ilike(like),
                )
            )
            .order_by(Lead.created_at.desc())
            .limit(limit)
        ).all()
        for l in leads:
            results.append(
                {
                    "type": "enquiry",
                    "id": l.id,
                    "title": l.full_name,
                    "subtitle": f"{l.phone} • {l.status.value}",
                    "path": f"/enquiries?selected={l.id}",
                }
            )

    students = db.scalars(
        visible_students_query(db, current_user)
        .where(
            or_(
                Student.full_name.ilike(like),
                Student.phone.ilike(like),
                Student.email.ilike(like),
            )
        )
        .limit(limit)
    ).all()
    for s in students:
        results.append(
            {
                "type": "student",
                "id": s.id,
                "title": s.full_name,
                "subtitle": f"{s.phone} • {s.licence_status.value}",
                "path": f"/students/{s.id}",
            }
        )

    if current_user.role in (*STAFF_ROLES, UserRole.INSTRUCTOR):
        vehicles = db.scalars(
            select(Vehicle)
            .where(
                or_(
                    Vehicle.registration_number.ilike(like),
                    Vehicle.brand.ilike(like),
                    Vehicle.model.ilike(like),
                )
            )
            .limit(limit)
        ).all()
        for v in vehicles:
            results.append(
                {
                    "type": "vehicle",
                    "id": v.id,
                    "title": v.registration_number,
                    "subtitle": f"{v.brand} {v.model} • {v.availability_status.value}",
                    "path": "/fleet",
                }
            )

        instructors = db.scalars(
            select(Instructor)
            .where(
                or_(
                    Instructor.full_name.ilike(like),
                    Instructor.employee_code.ilike(like),
                )
            )
            .limit(limit)
        ).all()
        for ins in instructors:
            results.append(
                {
                    "type": "instructor",
                    "id": ins.id,
                    "title": ins.full_name,
                    "subtitle": f"{ins.employee_code} • {ins.employment_status.value}",
                    "path": "/instructors",
                }
            )

    return {"results": results[: limit * 3]}
