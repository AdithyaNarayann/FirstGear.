from datetime import datetime
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ReviewStatus(str, enum.Enum):
    REQUESTED = "requested"
    SUBMITTED = "submitted"
    DECLINED = "declined"


class DrivingSkill(Base):
    __tablename__ = "driving_skills"

    id: Mapped[int] = mapped_column(primary_key=True)

    code: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False, index=True
    )

    name: Mapped[str] = mapped_column(String(120), nullable=False)

    category: Mapped[str] = mapped_column(String(60), nullable=False)

    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class LessonEvaluation(Base):
    __tablename__ = "lesson_evaluations"

    __table_args__ = (
        CheckConstraint(
            "overall_rating >= 1 AND overall_rating <= 5",
            name="ck_eval_rating_range",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("lesson_bookings.id"), unique=True, nullable=False
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id"), nullable=False, index=True
    )

    overall_rating: Mapped[int] = mapped_column(Integer, nullable=False)

    summary_notes: Mapped[str] = mapped_column(Text, nullable=False)

    weak_areas: Mapped[str | None] = mapped_column(Text, nullable=True)

    improvement_areas: Mapped[str | None] = mapped_column(Text, nullable=True)

    recommended_next_practice: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class SkillProgressRecord(Base):
    """Append-only learner skill progress history across instructors."""

    __tablename__ = "skill_progress_records"

    __table_args__ = (
        CheckConstraint(
            "rating >= 1 AND rating <= 5", name="ck_skill_rating_range"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    evaluation_id: Mapped[int] = mapped_column(
        ForeignKey("lesson_evaluations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("lesson_bookings.id"), nullable=False, index=True
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id"), nullable=False
    )

    skill_id: Mapped[int] = mapped_column(
        ForeignKey("driving_skills.id"), nullable=False, index=True
    )

    rating: Mapped[int] = mapped_column(Integer, nullable=False)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    weak_area_flagged: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )


class CourseReview(Base):
    __tablename__ = "course_reviews"

    __table_args__ = (
        CheckConstraint(
            "rating IS NULL OR (rating >= 1 AND rating <= 5)",
            name="ck_review_rating_range",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True
    )

    rating: Mapped[int | None] = mapped_column(Integer, nullable=True)

    comment: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[ReviewStatus] = mapped_column(
        Enum(
            ReviewStatus,
            name="review_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=ReviewStatus.REQUESTED,
        nullable=False,
    )

    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
