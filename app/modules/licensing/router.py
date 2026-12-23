from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.modules.identity.models import User, UserRole
from app.modules.licensing.models import LicenceCase, RTOTestAttempt
from app.modules.licensing.schemas import (
    DrivingLicenceRecordRequest,
    LearnersLicenceRecordRequest,
    LicenceCaseCreate,
    LicenceCaseResponse,
    RTOTestAttemptResponse,
    RTOTestBookRequest,
    RTOTestResultRequest,
)
from app.modules.licensing.service import (
    book_rto_driving_test,
    create_licence_case,
    get_expiring_learner_licences,
    record_final_driving_licence,
    record_learners_licence,
    record_rto_test_result,
)
from app.modules.students.service import get_visible_student

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.post("/cases", response_model=LicenceCaseResponse, status_code=201)
def open_licence_case(
    data: LicenceCaseCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_licence_case(db, data, current_user)


@router.get("/cases", response_model=list[LicenceCaseResponse])
def list_licence_cases(
    student_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role in STAFF_ROLES:
        query = select(LicenceCase)
        if student_id is not None:
            query = query.where(LicenceCase.student_id == student_id)
        return db.scalars(query.order_by(LicenceCase.created_at.desc())).all()

    if student_id is None:
        from app.modules.students.service import visible_students_query

        student_ids = db.scalars(
            select(visible_students_query(db, current_user).subquery().c.id)
        ).all()
        if not student_ids:
            return []
        return db.scalars(
            select(LicenceCase)
            .where(LicenceCase.student_id.in_(student_ids))
            .order_by(LicenceCase.created_at.desc())
        ).all()

    student = get_visible_student(db, student_id, current_user)
    return db.scalars(
        select(LicenceCase)
        .where(LicenceCase.student_id == student.id)
        .order_by(LicenceCase.created_at.desc())
    ).all()


@router.get("/alerts/expiring", response_model=list[LicenceCaseResponse])
def list_expiring_ll(
    days_ahead: int = Query(default=30, ge=0, le=180),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return get_expiring_learner_licences(db, days_ahead=days_ahead)


@router.get("/cases/{case_id}", response_model=LicenceCaseResponse)
def get_licence_case(
    case_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    case = db.get(LicenceCase, case_id)
    if not case:
        raise HTTPException(404, "Licence case not found")
    if current_user.role not in STAFF_ROLES:
        get_visible_student(db, case.student_id, current_user)
    return case


@router.post("/cases/{case_id}/learners-licence", response_model=LicenceCaseResponse)
def record_ll(
    case_id: int,
    data: LearnersLicenceRecordRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_learners_licence(
        db, case_id=case_id, data=data, actor_user=current_user
    )


@router.post(
    "/cases/{case_id}/rto-tests",
    response_model=RTOTestAttemptResponse,
    status_code=status.HTTP_201_CREATED,
)
def book_rto_test(
    case_id: int,
    data: RTOTestBookRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return book_rto_driving_test(
        db, case_id=case_id, data=data, actor_user=current_user
    )


@router.get(
    "/cases/{case_id}/rto-tests", response_model=list[RTOTestAttemptResponse]
)
def list_rto_tests(
    case_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    case = db.get(LicenceCase, case_id)
    if not case:
        raise HTTPException(404, "Licence case not found")
    if current_user.role not in STAFF_ROLES:
        get_visible_student(db, case.student_id, current_user)
    return db.scalars(
        select(RTOTestAttempt)
        .where(RTOTestAttempt.licence_case_id == case.id)
        .order_by(RTOTestAttempt.attempt_number.asc())
    ).all()


@router.post(
    "/rto-tests/{attempt_id}/result", response_model=RTOTestAttemptResponse
)
def submit_rto_test_result(
    attempt_id: int,
    data: RTOTestResultRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_rto_test_result(
        db, attempt_id=attempt_id, data=data, actor_user=current_user
    )


@router.post("/cases/{case_id}/driving-licence", response_model=LicenceCaseResponse)
def record_dl(
    case_id: int,
    data: DrivingLicenceRecordRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_final_driving_licence(
        db, case_id=case_id, data=data, actor_user=current_user
    )
