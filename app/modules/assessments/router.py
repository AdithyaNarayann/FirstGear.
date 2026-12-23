from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.modules.assessments.models import (
    PracticeTestAttempt,
    Question,
    QuestionCategory,
)
from app.modules.assessments.schemas import (
    AttemptCreateRequest,
    AttemptResultResponse,
    AttemptStartResponse,
    AttemptSubmitRequest,
    QuestionAdminResponse,
    QuestionCategoryCreate,
    QuestionCategoryResponse,
    QuestionCreate,
    QuestionUpdate,
    ReadinessCohortEntry,
    ReadinessResponse,
)
from app.modules.assessments.service import (
    compute_student_readiness,
    get_attempt_detail,
    list_readiness_cohort,
    start_practice_attempt,
    submit_practice_attempt,
)
from app.modules.identity.models import User, UserRole
from app.modules.students.service import assert_student_progress_access

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.get("/categories", response_model=list[QuestionCategoryResponse])
def list_categories(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return db.scalars(
        select(QuestionCategory)
        .where(QuestionCategory.is_active.is_(True))
        .order_by(QuestionCategory.name.asc())
    ).all()


@router.post(
    "/categories",
    response_model=QuestionCategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category(
    data: QuestionCategoryCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    cat = QuestionCategory(
        code=data.code.strip().upper(),
        name=data.name.strip(),
        description=data.description,
    )
    try:
        db.add(cat)
        db.commit()
        db.refresh(cat)
        return cat
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Category code already exists")


@router.post(
    "/questions",
    response_model=QuestionAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_question(
    data: QuestionCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    if not db.get(QuestionCategory, data.category_id):
        raise HTTPException(404, "Question category not found")
    q = Question(
        category_id=data.category_id,
        prompt=data.prompt.strip(),
        options=[
            {"key": opt.key.strip().upper(), "text": opt.text.strip()}
            for opt in data.options
        ],
        correct_option=data.correct_option.strip().upper(),
        explanation=data.explanation,
        difficulty=data.difficulty,
    )
    db.add(q)
    db.commit()
    db.refresh(q)
    return q


@router.get("/questions", response_model=list[QuestionAdminResponse])
def list_questions_admin(
    category_id: int | None = None,
    active_only: bool = True,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    """Admin-only question bank inspection (contains correct answers)."""
    query = select(Question)
    if active_only:
        query = query.where(Question.is_active.is_(True))
    if category_id is not None:
        query = query.where(Question.category_id == category_id)
    return db.scalars(query.order_by(Question.id.asc())).all()


@router.patch("/questions/{question_id}", response_model=QuestionAdminResponse)
def update_question(
    question_id: int,
    data: QuestionUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(404, "Question not found")
    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")
    if "options" in updates and updates["options"] is not None:
        updates["options"] = [
            {"key": opt["key"].strip().upper(), "text": opt["text"].strip()}
            for opt in updates["options"]
        ]
    if "correct_option" in updates and updates["correct_option"] is not None:
        updates["correct_option"] = updates["correct_option"].strip().upper()
    for k, v in updates.items():
        setattr(q, k, v)
    db.commit()
    db.refresh(q)
    return q


@router.get("/availability")
def get_question_bank_availability(
    category_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    from sqlalchemy import func

    categories = db.scalars(
        select(QuestionCategory)
        .where(QuestionCategory.is_active.is_(True))
        .order_by(QuestionCategory.id.asc())
    ).all()
    counts = dict(
        db.execute(
            select(Question.category_id, func.count(Question.id))
            .where(Question.is_active.is_(True))
            .group_by(Question.category_id)
        ).all()
    )
    by_category = [
        {
            "category_id": c.id,
            "code": c.code,
            "name": c.name,
            "active_count": int(counts.get(c.id, 0)),
        }
        for c in categories
    ]
    if category_id is not None:
        matched = next((x for x in by_category if x["category_id"] == category_id), None)
        if not matched:
            raise HTTPException(404, "Active question category not found")
        total_active = matched["active_count"]
    else:
        total_active = sum(int(v) for v in counts.values())
    return {
        "total_active_questions": total_active,
        "by_category": by_category,
    }


@router.post(
    "/attempts",
    response_model=AttemptStartResponse,
    status_code=status.HTTP_201_CREATED,
)
def start_attempt(
    data: AttemptCreateRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    return start_practice_attempt(db, data, current_user)


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptResultResponse)
def submit_attempt(
    attempt_id: int,
    data: AttemptSubmitRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    return submit_practice_attempt(
        db, attempt_id=attempt_id, data=data, actor_user=current_user
    )


@router.get("/attempts/{attempt_id}")
def get_attempt(
    attempt_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_attempt_detail(db, attempt_id=attempt_id, actor_user=current_user)


@router.get("/students/{student_id}/attempts", response_model=list[AttemptResultResponse])
def list_student_attempts(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = assert_student_progress_access(db, student_id, current_user)
    attempts = db.scalars(
        select(PracticeTestAttempt)
        .where(PracticeTestAttempt.student_id == student.id)
        .order_by(PracticeTestAttempt.started_at.desc())
    ).all()
    return [
        AttemptResultResponse(
            attempt_id=a.id,
            student_id=a.student_id,
            category_id=a.category_id,
            total_questions=a.total_questions,
            pass_percentage=a.pass_percentage,
            score_count=a.score_count,
            score_percentage=a.score_percentage,
            passed=a.passed,
            status=a.status,
            started_at=a.started_at,
            submitted_at=a.submitted_at,
            breakdown=[],
        )
        for a in attempts
    ]


@router.get("/readiness", response_model=list[ReadinessCohortEntry])
def school_readiness_cohort(
    ready_only: bool | None = None,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    return list_readiness_cohort(db, ready_only=ready_only, q=q, limit=limit)


@router.get("/students/{student_id}/readiness", response_model=ReadinessResponse)
def student_readiness(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = assert_student_progress_access(db, student_id, current_user)
    return compute_student_readiness(db, student.id)
