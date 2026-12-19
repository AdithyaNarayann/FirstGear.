from datetime import date, datetime
from decimal import Decimal
import enum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PayrollStatus(str, enum.Enum):
    DRAFT = "draft"
    APPROVED = "approved"
    PAID = "paid"
    CANCELLED = "cancelled"


class InstructorPayroll(Base):
    __tablename__ = "instructor_payrolls"

    __table_args__ = (
        CheckConstraint("period_end >= period_start", name="ck_payroll_period_valid"),
        CheckConstraint(
            "completed_lessons_count >= 0", name="ck_payroll_lessons_nonneg"
        ),
        CheckConstraint("gross_amount >= 0", name="ck_payroll_gross_nonneg"),
        CheckConstraint("net_amount >= 0", name="ck_payroll_net_nonneg"),
        Index(
            "uq_payroll_active_period",
            "instructor_id",
            "period_start",
            "period_end",
            unique=True,
            postgresql_where=text("status != 'cancelled'"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    payroll_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id"), nullable=False, index=True
    )

    period_start: Mapped[date] = mapped_column(Date, nullable=False)

    period_end: Mapped[date] = mapped_column(Date, nullable=False)

    completed_lessons_count: Mapped[int] = mapped_column(Integer, nullable=False)

    total_teaching_minutes: Mapped[int] = mapped_column(Integer, nullable=False)

    total_teaching_hours: Mapped[Decimal] = mapped_column(
        Numeric(8, 2), nullable=False
    )

    compensation_model_snapshot: Mapped[str] = mapped_column(
        String(30), nullable=False
    )

    rate_snapshot: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    gross_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    adjustments_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    adjustment_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    net_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    status: Mapped[PayrollStatus] = mapped_column(
        Enum(
            PayrollStatus,
            name="payroll_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=PayrollStatus.DRAFT,
        nullable=False,
    )

    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    payment_reference: Mapped[str | None] = mapped_column(
        String(100), nullable=True
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    approved_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class PayrollLessonItem(Base):
    """Links each completed lesson uniquely to at most one payroll entry."""

    __tablename__ = "payroll_lesson_items"

    id: Mapped[int] = mapped_column(primary_key=True)

    payroll_id: Mapped[int] = mapped_column(
        ForeignKey("instructor_payrolls.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("lesson_bookings.id"),
        unique=True,
        nullable=False,
    )

    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)

    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
