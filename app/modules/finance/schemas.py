from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.finance.models import (
    InvoiceStatus,
    PaymentMethod,
    PaymentStatus,
    RevenueCategory,
)


class InvoiceLineItemInput(BaseModel):
    category: RevenueCategory
    description: str = Field(min_length=2, max_length=255)
    quantity: int = Field(default=1, ge=1)
    unit_price: Decimal = Field(ge=0)
    is_govt_fee: bool = False
    is_taxable: bool = True
    tax_rate_percent: Decimal | None = Field(default=None, ge=0, le=100)

    @model_validator(mode="after")
    def validate_govt_fee(self):
        if self.category == RevenueCategory.GOVT_RTO_FEE:
            self.is_govt_fee = True
        if self.is_govt_fee:
            self.is_taxable = False
            self.tax_rate_percent = Decimal("0.00")
        elif not self.is_taxable:
            self.tax_rate_percent = Decimal("0.00")
        return self


class InvoiceLineItemResponse(BaseModel):
    id: int
    category: RevenueCategory
    description: str
    quantity: int
    unit_price: Decimal
    is_govt_fee: bool
    is_taxable: bool
    tax_rate_percent: Decimal
    line_subtotal: Decimal
    line_tax: Decimal
    line_total: Decimal

    model_config = ConfigDict(from_attributes=True)


class InvoiceCreate(BaseModel):
    student_id: int
    enrollment_id: int | None = None
    due_date: date | None = None
    notes: str | None = None
    line_items: list[InvoiceLineItemInput] = Field(min_length=1)


class EnrollmentInvoiceCreate(BaseModel):
    tax_rate_percent: Decimal | None = Field(default=None, ge=0, le=100)
    is_taxable: bool = True
    govt_rto_fee_amount: Decimal = Field(default=Decimal("0.00"), ge=0)
    govt_rto_fee_description: str = Field(
        default="Government RTO Licence & Test Fee", max_length=255
    )
    due_date: date | None = None
    notes: str | None = None


class ExtraLessonInvoiceCreate(BaseModel):
    tax_rate_percent: Decimal | None = Field(default=None, ge=0, le=100)
    is_taxable: bool = True
    due_date: date | None = None
    notes: str | None = None


class PaymentRecordRequest(BaseModel):
    amount: Decimal = Field(gt=0)
    payment_method: PaymentMethod
    reference_number: str | None = Field(default=None, max_length=100)
    idempotency_key: str | None = Field(default=None, max_length=150)
    notes: str | None = None


class PaymentResponse(BaseModel):
    id: int
    receipt_number: str
    invoice_id: int
    student_id: int
    amount: Decimal
    payment_method: PaymentMethod
    status: PaymentStatus
    reference_number: str | None
    idempotency_key: str | None
    paid_at: datetime
    notes: str | None

    model_config = ConfigDict(from_attributes=True)


class RefundCreateRequest(BaseModel):
    amount: Decimal = Field(gt=0)
    payment_id: int | None = None
    refund_method: PaymentMethod
    reason: str = Field(min_length=2, max_length=500)
    idempotency_key: str | None = Field(default=None, max_length=150)


class RefundResponse(BaseModel):
    id: int
    refund_number: str
    invoice_id: int
    payment_id: int | None
    amount: Decimal
    refund_method: PaymentMethod
    reason: str
    refunded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class InvoiceResponse(BaseModel):
    id: int
    invoice_number: str
    student_id: int
    student_name: str | None = None
    enrollment_id: int | None
    extra_lesson_purchase_id: int | None
    currency: str
    subtotal_amount: Decimal
    tax_amount: Decimal
    govt_fee_amount: Decimal
    total_amount: Decimal
    paid_amount: Decimal
    refunded_amount: Decimal
    outstanding_balance: Decimal
    status: InvoiceStatus
    due_date: date | None
    issued_at: datetime
    notes: str | None
    line_items: list[InvoiceLineItemResponse] = []
    payments: list[PaymentResponse] = []
    refunds: list[RefundResponse] = []

    model_config = ConfigDict(from_attributes=True)


class InvoiceListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[InvoiceResponse]
