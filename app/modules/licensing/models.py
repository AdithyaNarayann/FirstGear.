from datetime import date, datetime
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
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


class LicenceStage(str, enum.Enum):
    DOCUMENTS_PENDING = "documents_pending"
    LL_APPLIED = "ll_applied"
    LL_ISSUED = "ll_issued"
    DL_ELIGIBLE = "dl_eligible"
    TEST_SCHEDULED = "test_scheduled"
    TEST_FAILED = "test_failed"
    TEST_PASSED = "test_passed"
    DL_ISSUED = "dl_issued"
    LL_EXPIRED = "ll_expired"


class RTOTestOutcome(str, enum.Enum):
    SCHEDULED = "scheduled"
    PASSED = "passed"
    FAILED = "failed"
    ABSENT = "absent"
    CANCELLED = "cancelled"


class LicenceCase(Base):
    __tablename__ = "licence_cases"

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True, index=True
    )

    rto_office: Mapped[str] = mapped_column(String(150), nullable=False)

    vehicle_class: Mapped[str] = mapped_column(String(50), nullable=False)

    stage: Mapped[LicenceStage] = mapped_column(
        Enum(
            LicenceStage,
            name="licence_stage",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=LicenceStage.DOCUMENTS_PENDING,
        nullable=False,
        index=True,
    )

    documents_submitted: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    ll_application_number: Mapped[str | None] = mapped_column(
        String(80), nullable=True
    )

    ll_application_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    ll_number: Mapped[str | None] = mapped_column(
        String(80), unique=True, nullable=True
    )

    ll_issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    ll_expiry_date: Mapped[date | None] = mapped_column(
        Date, nullable=True, index=True
    )

    dl_eligibility_date: Mapped[date | None] = mapped_column(
        Date, nullable=True
    )

    dl_application_number: Mapped[str | None] = mapped_column(
        String(80), nullable=True
    )

    dl_number: Mapped[str | None] = mapped_column(
        String(80), unique=True, nullable=True
    )

    dl_issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    dl_expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class RTOTestAttempt(Base):
    __tablename__ = "rto_test_attempts"

    __table_args__ = (
        CheckConstraint(
            "attempt_number >= 1", name="ck_rto_attempt_number_positive"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    licence_case_id: Mapped[int] = mapped_column(
        ForeignKey("licence_cases.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)

    test_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    rto_office: Mapped[str] = mapped_column(String(150), nullable=False)

    practised_vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id"), nullable=True
    )

    assigned_vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id"), nullable=True
    )

    booking_id: Mapped[int | None] = mapped_column(
        ForeignKey("lesson_bookings.id"), nullable=True
    )

    outcome: Mapped[RTOTestOutcome] = mapped_column(
        Enum(
            RTOTestOutcome,
            name="rto_test_outcome",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=RTOTestOutcome.SCHEDULED,
        nullable=False,
        index=True,
    )

    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    retest_eligible_from: Mapped[date | None] = mapped_column(Date, nullable=True)

    recorded_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    recorded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
