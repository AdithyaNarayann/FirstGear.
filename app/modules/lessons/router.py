from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.modules.identity.models import User, UserRole
from app.modules.lessons.models import CourseReview, DrivingSkill
from app.modules.lessons.schemas import (
    CourseReviewResponse,
    CourseReviewSubmitRequest,
    DrivingSkillCreate,
    DrivingSkillResponse,
    LessonCompleteRequest,
    LessonEvaluationResponse,
)
from app.modules.lessons.service import (
    complete_lesson_booking,
    get_student_progress_report,
    mark_booking_no_show,
    submit_course_review,
)
from app.modules.scheduling.schemas import BookingResponse
from app.modules.students.models import Student
from app.modules.students.service import assert_student_progress_access

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.get("/skills", response_model=list[DrivingSkillResponse])
def list_skills(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return db.scalars(
        select(DrivingSkill)
        .where(DrivingSkill.is_active.is_(True))
        .order_by(DrivingSkill.category.asc(), DrivingSkill.name.asc())
    ).all()


@router.post(
    "/skills",
    response_model=DrivingSkillResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_skill(
    data: DrivingSkillCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    skill = DrivingSkill(
        code=data.code.strip().upper(),
        name=data.name.strip(),
        category=data.category.strip().lower(),
        description=data.description,
    )
    try:
        db.add(skill)
        db.commit()
        db.refresh(skill)
        return skill
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Skill code already exists")


@router.post(
    "/bookings/{booking_id}/complete",
    response_model=LessonEvaluationResponse,
)
def complete_lesson(
    booking_id: int,
    data: LessonCompleteRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    return complete_lesson_booking(
        db, booking_id=booking_id, data=data, actor_user=current_user
    )


@router.post("/bookings/{booking_id}/no-show", response_model=BookingResponse)
def no_show_lesson(
    booking_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    return mark_booking_no_show(
        db, booking_id=booking_id, actor_user=current_user
    )


@router.get("/students/{student_id}/progress")
def student_progress(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = assert_student_progress_access(db, student_id, current_user)
    return get_student_progress_report(db, student.id)


@router.get("/reviews", response_model=list[CourseReviewResponse])
def list_reviews(
    student_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(CourseReview)
    if current_user.role == UserRole.STUDENT:
        student = db.scalar(
            select(Student).where(Student.user_id == current_user.id)
        )
        if not student:
            return []
        query = query.where(CourseReview.student_id == student.id)
    elif current_user.role not in STAFF_ROLES:
        raise HTTPException(403, "Insufficient permissions")
    elif student_id is not None:
        query = query.where(CourseReview.student_id == student_id)
    return db.scalars(query.order_by(CourseReview.created_at.desc())).all()


@router.post("/reviews/{review_id}/submit", response_model=CourseReviewResponse)
def submit_review(
    review_id: int,
    data: CourseReviewSubmitRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    return submit_course_review(
        db, review_id=review_id, data=data, actor_user=current_user
    )
