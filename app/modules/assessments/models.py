from datetime import datetime
from decimal import Decimal
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class QuestionDifficulty(str, enum.Enum):
    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"


class TestAttemptStatus(str, enum.Enum):
    IN_PROGRESS = "in_progress"
    SUBMITTED = "submitted"


class QuestionCategory(Base):
    __tablename__ = "question_categories"

    id: Mapped[int] = mapped_column(primary_key=True)

    code: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False, index=True
    )

    name: Mapped[str] = mapped_column(String(120), nullable=False)

    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[int] = mapped_column(primary_key=True)

    category_id: Mapped[int] = mapped_column(
        ForeignKey("question_categories.id"), nullable=False, index=True
    )

    prompt: Mapped[str] = mapped_column(Text, nullable=False)

    options: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)

    correct_option: Mapped[str] = mapped_column(String(10), nullable=False)

    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)

    difficulty: Mapped[QuestionDifficulty] = mapped_column(
        Enum(
            QuestionDifficulty,
            name="question_difficulty",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=QuestionDifficulty.MEDIUM,
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class PracticeTestAttempt(Base):
    __tablename__ = "practice_test_attempts"

    __table_args__ = (
        CheckConstraint(
            "total_questions > 0", name="ck_attempt_total_questions_positive"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("question_categories.id"), nullable=True
    )

    question_ids: Mapped[list[int]] = mapped_column(JSONB, nullable=False)

    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)

    pass_percentage: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), default=Decimal("70.00"), nullable=False
    )

    score_count: Mapped[int | None] = mapped_column(Integer, nullable=True)

    score_percentage: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2), nullable=True
    )

    passed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    status: Mapped[TestAttemptStatus] = mapped_column(
        Enum(
            TestAttemptStatus,
            name="test_attempt_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=TestAttemptStatus.IN_PROGRESS,
        nullable=False,
    )

    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class PracticeTestAnswer(Base):
    __tablename__ = "practice_test_answers"

    __table_args__ = (
        UniqueConstraint("attempt_id", "question_id", name="uq_attempt_question"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    attempt_id: Mapped[int] = mapped_column(
        ForeignKey("practice_test_attempts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id"), nullable=False
    )

    selected_option: Mapped[str] = mapped_column(String(10), nullable=False)

    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)

    answered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
