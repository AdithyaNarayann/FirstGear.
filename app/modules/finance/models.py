from datetime import date, datetime
from decimal import Decimal
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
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


class RevenueCategory(str, enum.Enum):
    COURSE_FEE = "course_fee"
    EXTRA_LESSON = "extra_lesson"
    REFRESHER_LESSON = "refresher_lesson"
    LICENCE_SERVICE = "licence_service"
    GOVT_RTO_FEE = "govt_rto_fee"
    OTHER_SERVICE = "other_service"


class InvoiceStatus(str, enum.Enum):
    DRAFT = "draft"
    ISSUED = "issued"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    REFUNDED = "refunded"
    VOID = "void"


class PaymentMethod(str, enum.Enum):
    CASH = "cash"
    CARD = "card"
    UPI = "upi"
    BANK_TRANSFER = "bank_transfer"
    CHEQUE = "cheque"
    ONLINE = "online"
    OTHER = "other"


class PaymentStatus(str, enum.Enum):
    CONFIRMED = "confirmed"
    REVERSED = "reversed"
    FAILED = "failed"


class Invoice(Base):
    __tablename__ = "invoices"

    __table_args__ = (
        CheckConstraint("subtotal_amount >= 0", name="ck_inv_subtotal_nonneg"),
        CheckConstraint("tax_amount >= 0", name="ck_inv_tax_nonneg"),
        CheckConstraint("govt_fee_amount >= 0", name="ck_inv_govt_fee_nonneg"),
        CheckConstraint("total_amount > 0", name="ck_inv_total_positive"),
        CheckConstraint("paid_amount >= 0", name="ck_inv_paid_nonneg"),
        CheckConstraint("refunded_amount >= 0", name="ck_inv_refunded_nonneg"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    invoice_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True, index=True
    )

    extra_lesson_purchase_id: Mapped[int | None] = mapped_column(
        ForeignKey("extra_lesson_purchases.id"), nullable=True, index=True
    )

    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)

    subtotal_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    tax_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    govt_fee_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    refunded_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    status: Mapped[InvoiceStatus] = mapped_column(
        Enum(
            InvoiceStatus,
            name="invoice_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=InvoiceStatus.ISSUED,
        nullable=False,
        index=True,
    )

    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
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


class InvoiceLineItem(Base):
    """Immutable snapshot of each billed fee, tax, or separate government RTO charge."""

    __tablename__ = "invoice_line_items"

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_line_qty_positive"),
        CheckConstraint("unit_price >= 0", name="ck_line_unit_price_nonneg"),
        CheckConstraint("tax_rate_percent >= 0", name="ck_line_tax_rate_nonneg"),
        CheckConstraint(
            "is_govt_fee = false OR (is_taxable = false AND tax_rate_percent = 0)",
            name="ck_govt_fee_nontaxable",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    category: Mapped[RevenueCategory] = mapped_column(
        Enum(
            RevenueCategory,
            name="revenue_category",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    description: Mapped[str] = mapped_column(String(255), nullable=False)

    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    is_govt_fee: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    is_taxable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    tax_rate_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), default=Decimal("0.00"), nullable=False
    )

    line_subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    line_tax: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)


class Payment(Base):
    __tablename__ = "payments"

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_payment_amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    receipt_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id"), nullable=False, index=True
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id"), nullable=False, index=True
    )

    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    payment_method: Mapped[PaymentMethod] = mapped_column(
        Enum(
            PaymentMethod,
            name="payment_method",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    status: Mapped[PaymentStatus] = mapped_column(
        Enum(
            PaymentStatus,
            name="payment_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=PaymentStatus.CONFIRMED,
        nullable=False,
    )

    reference_number: Mapped[str | None] = mapped_column(
        String(100), nullable=True
    )

    idempotency_key: Mapped[str | None] = mapped_column(
        String(150), unique=True, nullable=True
    )

    paid_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    recorded_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Refund(Base):
    __tablename__ = "refunds"

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_refund_amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    refund_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id"), nullable=False, index=True
    )

    payment_id: Mapped[int | None] = mapped_column(
        ForeignKey("payments.id"), nullable=True
    )

    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    refund_method: Mapped[PaymentMethod] = mapped_column(
        Enum(
            PaymentMethod,
            name="payment_method",
            create_type=False,
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    reason: Mapped[str] = mapped_column(Text, nullable=False)

    idempotency_key: Mapped[str | None] = mapped_column(
        String(150), unique=True, nullable=True
    )

    refunded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    processed_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
