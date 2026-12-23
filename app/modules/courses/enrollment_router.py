from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.modules.courses.models import (
    CreditLedgerEntry,
    Enrollment,
    ExtraLessonPurchase,
)
from app.modules.courses.schemas import (
    CreditAdjustmentRequest,
    CreditBalanceResponse,
    CreditLedgerEntryResponse,
    EnrollmentActivateRequest,
    EnrollmentCancelRequest,
    EnrollmentCreate,
    EnrollmentListResponse,
    EnrollmentResponse,
    ExtraLessonPurchaseCreate,
    ExtraLessonPurchaseResponse,
)
from app.modules.courses.service import (
    activate_enrollment,
    adjust_enrollment_credits,
    cancel_enrollment,
    complete_enrollment,
    create_enrollment,
    create_extra_lesson_purchase,
    get_enrollment_credit_balances,
)
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Guardian, Student, StudentGuardian

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


def visible_enrollment_query(db: Session, user: User):
    query = select(Enrollment)

    if user.role in STAFF_ROLES:
        return query

    if user.role == UserRole.STUDENT:
        return query.join(Student, Student.id == Enrollment.student_id).where(
            Student.user_id == user.id
        )

    if user.role == UserRole.PARENT:
        return (
            query.join(Student, Student.id == Enrollment.student_id)
            .join(StudentGuardian, StudentGuardian.student_id == Student.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                Guardian.user_id == user.id,
                (
                    StudentGuardian.can_view_progress.is_(True)
                    | StudentGuardian.can_view_bookings.is_(True)
                    | StudentGuardian.can_view_payments.is_(True)
                ),
            )
            .distinct()
        )

    raise HTTPException(403, "You cannot access enrolment records")


def get_visible_enrollment(
    db: Session,
    enrollment_id: int,
    user: User,
) -> Enrollment:
    enrollment = db.scalar(
        visible_enrollment_query(db, user).where(Enrollment.id == enrollment_id)
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")
    return enrollment


@router.post("/", response_model=EnrollmentResponse, status_code=201)
def create_new_enrollment(
    data: EnrollmentCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_enrollment(
        db=db,
        data=data,
        created_by_id=current_user.id,
    )


def _serialize_enrollments_batch(db: Session, enrollments: list[Enrollment]) -> list[dict]:
    if not enrollments:
        return []
    student_ids = list({e.student_id for e in enrollments})
    names = {
        sid: name
        for sid, name in db.execute(
            select(Student.id, Student.full_name).where(Student.id.in_(student_ids))
        ).all()
    }
    return [
        {
            "id": e.id,
            "enrollment_number": e.enrollment_number,
            "student_id": e.student_id,
            "student_name": names.get(e.student_id),
            "course_id": e.course_id,
            "course_code_snapshot": e.course_code_snapshot,
            "course_name_snapshot": e.course_name_snapshot,
            "unit_price_snapshot": e.unit_price_snapshot,
            "included_govt_fee_snapshot": e.included_govt_fee_snapshot,
            "quantity": e.quantity,
            "total_price": e.total_price,
            "status": e.status,
            "payment_override_reason": e.payment_override_reason,
            "cancellation_reason": e.cancellation_reason,
            "created_at": e.created_at,
            "activated_at": e.activated_at,
            "completed_at": e.completed_at,
            "cancelled_at": e.cancelled_at,
        }
        for e in enrollments
    ]


@router.get("/", response_model=EnrollmentListResponse)
def list_enrollments(
    student_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = visible_enrollment_query(db, current_user)
    if student_id is not None:
        query = query.where(Enrollment.student_id == student_id)
    query = query.order_by(Enrollment.created_at.desc(), Enrollment.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": _serialize_enrollments_batch(db, items),
    }


@router.get("/{enrollment_id}", response_model=EnrollmentResponse)
def get_enrollment(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    enr = get_visible_enrollment(db, enrollment_id, current_user)
    return _serialize_enrollments_batch(db, [enr])[0]


@router.post("/{enrollment_id}/activate", response_model=EnrollmentResponse)
def activate(
    enrollment_id: int,
    data: EnrollmentActivateRequest | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    payload = data or EnrollmentActivateRequest()
    return activate_enrollment(
        db=db,
        enrollment_id=enrollment_id,
        activated_by_id=current_user.id,
        override_payment_check=payload.override_payment_check,
        override_reason=payload.override_reason,
    )


@router.post("/{enrollment_id}/complete", response_model=EnrollmentResponse)
def complete(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return complete_enrollment(db, enrollment_id, current_user.id)


@router.post("/{enrollment_id}/cancel", response_model=EnrollmentResponse)
def cancel(
    enrollment_id: int,
    data: EnrollmentCancelRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return cancel_enrollment(db, enrollment_id, data.reason, current_user.id)


@router.get("/{enrollment_id}/credits", response_model=list[CreditBalanceResponse])
def get_credit_balances(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    enrollment = get_visible_enrollment(db, enrollment_id, current_user)
    return get_enrollment_credit_balances(db, enrollment.id)


@router.get(
    "/{enrollment_id}/credits/ledger",
    response_model=list[CreditLedgerEntryResponse],
)
def get_credit_ledger(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    enrollment = get_visible_enrollment(db, enrollment_id, current_user)
    return db.scalars(
        select(CreditLedgerEntry)
        .where(CreditLedgerEntry.enrollment_id == enrollment.id)
        .order_by(CreditLedgerEntry.created_at.asc(), CreditLedgerEntry.id.asc())
    ).all()


@router.post(
    "/{enrollment_id}/credits/adjust",
    response_model=CreditLedgerEntryResponse,
    status_code=201,
)
def adjust_credits(
    enrollment_id: int,
    data: CreditAdjustmentRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return adjust_enrollment_credits(
        db,
        enrollment_id=enrollment_id,
        data=data,
        actor_user_id=current_user.id,
    )


@router.post(
    "/{enrollment_id}/extra-lessons",
    response_model=ExtraLessonPurchaseResponse,
    status_code=201,
)
def purchase_extra_lessons(
    enrollment_id: int,
    data: ExtraLessonPurchaseCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_extra_lesson_purchase(
        db=db,
        enrollment_id=enrollment_id,
        data=data,
        created_by_id=current_user.id,
    )


@router.get(
    "/{enrollment_id}/extra-lessons",
    response_model=list[ExtraLessonPurchaseResponse],
)
def list_extra_lessons(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    enrollment = get_visible_enrollment(db, enrollment_id, current_user)
    return db.scalars(
        select(ExtraLessonPurchase)
        .where(ExtraLessonPurchase.enrollment_id == enrollment.id)
        .order_by(ExtraLessonPurchase.created_at.desc())
    ).all()
