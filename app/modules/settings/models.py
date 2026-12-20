from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class SchoolSettings(Base):
    """Singleton persisted operational and pricing configuration for the school."""

    __tablename__ = "school_settings"

    __table_args__ = (
        CheckConstraint("id = 1", name="ck_school_settings_singleton"),
        CheckConstraint(
            "extra_lesson_price >= 0", name="ck_ss_extra_lesson_price_nonneg"
        ),
        CheckConstraint(
            "default_tax_rate_percent >= 0 AND default_tax_rate_percent <= 100",
            name="ck_ss_tax_rate_bounds",
        ),
        CheckConstraint(
            "min_activation_payment_percent >= 0 AND min_activation_payment_percent <= 100",
            name="ck_ss_min_activation_bounds",
        ),
        CheckConstraint(
            "operating_start_hour >= 0 AND operating_start_hour <= 23",
            name="ck_ss_op_start_bounds",
        ),
        CheckConstraint(
            "operating_end_hour >= 1 AND operating_end_hour <= 24 AND operating_end_hour > operating_start_hour",
            name="ck_ss_op_end_bounds",
        ),
        CheckConstraint(
            "cancellation_cutoff_hours >= 0",
            name="ck_ss_cancel_cutoff_nonneg",
        ),
        CheckConstraint(
            "reminder_lead_hours >= 1",
            name="ck_ss_reminder_lead_pos",
        ),
        CheckConstraint(
            "pickup_buffer_minutes >= 0",
            name="ck_ss_pickup_buffer_nonneg",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)

    school_name: Mapped[str] = mapped_column(
        String(150), default="FirstGear Driving School", nullable=False
    )

    extra_lesson_price: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), default=Decimal("450.00"), nullable=False
    )

    default_tax_rate_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), default=Decimal("18.00"), nullable=False
    )

    min_activation_payment_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), default=Decimal("50.00"), nullable=False
    )

    operating_start_hour: Mapped[int] = mapped_column(
        Integer, default=6, nullable=False
    )

    operating_end_hour: Mapped[int] = mapped_column(
        Integer, default=20, nullable=False
    )

    cancellation_cutoff_hours: Mapped[int] = mapped_column(
        Integer, default=3, nullable=False
    )

    reminder_lead_hours: Mapped[int] = mapped_column(
        Integer, default=24, nullable=False
    )

    pickup_buffer_minutes: Mapped[int] = mapped_column(
        Integer, default=15, nullable=False
    )

    updated_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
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
