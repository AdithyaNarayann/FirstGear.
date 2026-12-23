from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, require_roles
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import Instructor
from app.modules.payroll.models import InstructorPayroll
from app.modules.payroll.schemas import (
    PayrollAdjustRequest,
    PayrollGenerateRequest,
    PayrollPayRequest,
    PayrollResponse,
)
from app.modules.payroll.service import (
    adjust_payroll,
    generate_instructor_payroll,
    pay_payroll,
    serialize_payroll,
)

router = APIRouter()


@router.post(
    "/generate",
    response_model=PayrollResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_payroll(
    data: PayrollGenerateRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return generate_instructor_payroll(db, data, current_user)


@router.get("/", response_model=list[PayrollResponse])
def list_payrolls(
    instructor_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.INSTRUCTOR)
    ),
):
    query = select(InstructorPayroll)
    if current_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(
            select(Instructor).where(Instructor.user_id == current_user.id)
        )
        if not inst:
            return []
        query = query.where(InstructorPayroll.instructor_id == inst.id)
    elif instructor_id is not None:
        query = query.where(InstructorPayroll.instructor_id == instructor_id)

    rows = db.scalars(
        query.order_by(
            InstructorPayroll.period_end.desc(), InstructorPayroll.id.desc()
        )
    ).all()
    return [serialize_payroll(db, p) for p in rows]


@router.get("/{payroll_id}", response_model=PayrollResponse)
def get_payroll(
    payroll_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.INSTRUCTOR)
    ),
):
    payroll = db.get(InstructorPayroll, payroll_id)
    if not payroll:
        raise HTTPException(404, "Payroll record not found")
    if current_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(
            select(Instructor).where(Instructor.user_id == current_user.id)
        )
        if not inst or payroll.instructor_id != inst.id:
            raise HTTPException(403, "Not authorised to view this payroll")
    return serialize_payroll(db, payroll)


@router.patch("/{payroll_id}/adjust", response_model=PayrollResponse)
def adjust_payroll_entry(
    payroll_id: int,
    data: PayrollAdjustRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return adjust_payroll(db, payroll_id, data, current_user)


@router.post("/{payroll_id}/pay", response_model=PayrollResponse)
def mark_payroll_paid(
    payroll_id: int,
    data: PayrollPayRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return pay_payroll(db, payroll_id, data, current_user)
