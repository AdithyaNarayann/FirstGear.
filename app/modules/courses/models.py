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
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class CoursePricingModel(str, enum.Enum):
    FIXED_PACKAGE = "fixed_package"
    PER_LESSON = "per_lesson"


class CourseComponentType(str, enum.Enum):
    DRIVING_LESSON = "driving_lesson"
    SIMULATOR_SESSION = "simulator_session"
    THEORY_ACCESS = "theory_access"
    ROAD_SIGNS_CLASS = "road_signs_class"
    PICKUP_SERVICE = "pickup_service"
    LICENCE_ASSISTANCE = "licence_assistance"
    RTO_TEST_BOOKING = "rto_test_booking"
    TEST_DAY_VEHICLE = "test_day_vehicle"


class EnrollmentStatus(str, enum.Enum):
    PENDING_PAYMENT = "pending_payment"
    ACTIVE = "active"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class CreditEntryReason(str, enum.Enum):
    ENROLLMENT_GRANT = "enrollment_grant"
    LESSON_CONSUMPTION = "lesson_consumption"
    LATE_CANCELLATION = "late_cancellation"
    EXTRA_LESSON_PURCHASE = "extra_lesson_purchase"
    MANUAL_ADJUSTMENT = "manual_adjustment"
    REFUND = "refund"


class ExtraLessonPurchaseStatus(str, enum.Enum):
    PENDING_PAYMENT = "pending_payment"
    PAID = "paid"
    CANCELLED = "cancelled"


class Course(Base):
    __tablename__ = "courses"

    __table_args__ = (
        CheckConstraint("price > 0", name="ck_course_price_positive"),
        CheckConstraint(
            "included_govt_fee_amount >= 0 AND included_govt_fee_amount <= price",
            name="ck_course_included_govt_fee_valid",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    code: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    name: Mapped[str] = mapped_column(String(150), nullable=False)

    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    included_govt_fee_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)

    pricing_model: Mapped[CoursePricingModel] = mapped_column(
        Enum(
            CoursePricingModel,
            name="course_pricing_model",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class CourseComponent(Base):
    __tablename__ = "course_components"

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_course_component_quantity_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    component_type: Mapped[CourseComponentType] = mapped_column(
        Enum(
            CourseComponentType,
            name="course_component_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    label: Mapped[str] = mapped_column(String(200), nullable=False)

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)

    vehicle_type: Mapped[str | None] = mapped_column(String(50), nullable=True)


class Enrollment(Base):
    __tablename__ = "enrollments"

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_enrollment_quantity_positive"),
        CheckConstraint("total_price > 0", name="ck_enrollment_total_price_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    enrollment_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id"), nullable=False
    )

    # Purchase snapshots: never depend on mutable catalogue prices.
    course_code_snapshot: Mapped[str] = mapped_column(String(40), nullable=False)

    course_name_snapshot: Mapped[str] = mapped_column(String(150), nullable=False)

    unit_price_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False
    )

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    total_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    included_govt_fee_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    status: Mapped[EnrollmentStatus] = mapped_column(
        Enum(
            EnrollmentStatus,
            name="enrollment_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=EnrollmentStatus.PENDING_PAYMENT,
        nullable=False,
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    activated_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    payment_override_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    cancellation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    activated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class EnrollmentComponent(Base):
    """Immutable snapshot of each service included in an enrolment."""

    __tablename__ = "enrollment_components"

    __table_args__ = (
        CheckConstraint(
            "quantity > 0", name="ck_enrollment_component_quantity_positive"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    enrollment_id: Mapped[int] = mapped_column(
        ForeignKey("enrollments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    source_component_id: Mapped[int | None] = mapped_column(
        ForeignKey("course_components.id", ondelete="SET NULL"),
        nullable=True,
    )

    component_type: Mapped[str] = mapped_column(String(50), nullable=False)

    label: Mapped[str] = mapped_column(String(200), nullable=False)

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)

    vehicle_type: Mapped[str | None] = mapped_column(String(50), nullable=True)


class CreditLedgerEntry(Base):
    """Signed credit transactions."""

    __tablename__ = "credit_ledger"

    __table_args__ = (
        CheckConstraint("delta != 0", name="ck_credit_delta_nonzero"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    enrollment_id: Mapped[int] = mapped_column(
        ForeignKey("enrollments.id"), nullable=False, index=True
    )

    enrollment_component_id: Mapped[int] = mapped_column(
        ForeignKey("enrollment_components.id"), nullable=False, index=True
    )

    delta: Mapped[int] = mapped_column(Integer, nullable=False)

    reason: Mapped[CreditEntryReason] = mapped_column(
        Enum(
            CreditEntryReason,
            name="credit_entry_reason",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    idempotency_key: Mapped[str | None] = mapped_column(
        String(150), unique=True, nullable=True
    )

    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class ExtraLessonPurchase(Base):
    __tablename__ = "extra_lesson_purchases"

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_extra_lesson_quantity_positive"),
        CheckConstraint("unit_price > 0", name="ck_extra_lesson_unit_price_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    enrollment_id: Mapped[int] = mapped_column(
        ForeignKey("enrollments.id"), nullable=False, index=True
    )

    enrollment_component_id: Mapped[int] = mapped_column(
        ForeignKey("enrollment_components.id"), nullable=False
    )

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    total_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    status: Mapped[ExtraLessonPurchaseStatus] = mapped_column(
        Enum(
            ExtraLessonPurchaseStatus,
            name="extra_lesson_purchase_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=ExtraLessonPurchaseStatus.PENDING_PAYMENT,
        nullable=False,
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


from sqlalchemy import Index as _SAIndex, text as _sa_text


class CourseOfferStatus(str, enum.Enum):
    OFFERED = "offered"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    EXPIRED = "expired"
    CONVERTED = "converted"


class CourseOffer(Base):
    """Structured next-course recommendation generated after passing the driving test."""

    __tablename__ = "course_offers"

    __table_args__ = (
        _SAIndex(
            "uq_active_course_offer_per_student_course",
            "student_id",
            "recommended_course_id",
            unique=True,
            postgresql_where=_sa_text("status IN ('offered', 'accepted')"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    source_enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True, index=True
    )

    source_licence_case_id: Mapped[int | None] = mapped_column(
        ForeignKey("licence_cases.id"), nullable=True
    )

    recommended_course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id"), nullable=False, index=True
    )

    status: Mapped[CourseOfferStatus] = mapped_column(
        Enum(
            CourseOfferStatus,
            name="course_offer_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=CourseOfferStatus.OFFERED,
        nullable=False,
    )

    offer_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    staff_follow_up_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    offered_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    responded_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    converted_enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True
    )

    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    responded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
