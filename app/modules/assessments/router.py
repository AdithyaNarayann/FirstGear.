from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_roles
from app.db.session import get_db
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
    ReadinessResponse,
)
from app.modules.assessments.service import (
    compute_student_readiness,
    get_attempt_detail,
    start_practice_attempt,
    submit_practice_attempt,
)
from app.modules.identity.models import User, UserRole
from app.modules.students.service import assert_student_progress_access

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.get("/categories", response_model=list[QuestionCategoryResponse])
def list_categories(
    db: Session = Depends(get_db),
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
    db: Session = Depends(get_db),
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
    db: Session = Depends(get_db),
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
    db: Session = Depends(get_db),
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
    db: Session = Depends(get_db),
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


@router.post(
    "/attempts",
    response_model=AttemptStartResponse,
    status_code=status.HTTP_201_CREATED,
)
def start_attempt(
    data: AttemptCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    return start_practice_attempt(db, data, current_user)


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptResultResponse)
def submit_attempt(
    attempt_id: int,
    data: AttemptSubmitRequest,
    db: Session = Depends(get_db),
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
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_attempt_detail(db, attempt_id=attempt_id, actor_user=current_user)


@router.get("/students/{student_id}/attempts", response_model=list[AttemptResultResponse])
def list_student_attempts(
    student_id: int,
    db: Session = Depends(get_db),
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


@router.get("/students/{student_id}/readiness", response_model=ReadinessResponse)
def student_readiness(
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    student = assert_student_progress_access(db, student_id, current_user)
    return compute_student_readiness(db, student.id)
