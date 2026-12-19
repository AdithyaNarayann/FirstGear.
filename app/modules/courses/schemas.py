from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.courses.models import (
    CourseComponentType,
    CoursePricingModel,
    CreditEntryReason,
    EnrollmentStatus,
    ExtraLessonPurchaseStatus,
)


class CourseComponentCreate(BaseModel):
    component_type: CourseComponentType
    label: str = Field(min_length=2, max_length=200)
    quantity: int = Field(gt=0)
    duration_minutes: int | None = Field(default=None, gt=0)
    vehicle_type: str | None = Field(default=None, max_length=50)


class CourseComponentUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=2, max_length=200)
    quantity: int | None = Field(default=None, gt=0)
    duration_minutes: int | None = Field(default=None, gt=0)
    vehicle_type: str | None = Field(default=None, max_length=50)


class CourseComponentResponse(BaseModel):
    id: int
    component_type: CourseComponentType
    label: str
    quantity: int
    duration_minutes: int | None
    vehicle_type: str | None

    model_config = ConfigDict(from_attributes=True)


class CourseCreate(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=150)
    description: str | None = None
    price: Decimal = Field(gt=0)
    pricing_model: CoursePricingModel
    components: list[CourseComponentCreate] = Field(min_length=1)


class CourseUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = None
    price: Decimal | None = Field(default=None, gt=0)
    is_active: bool | None = None


class CourseResponse(BaseModel):
    id: int
    code: str
    name: str
    description: str | None
    price: Decimal
    currency: str
    pricing_model: CoursePricingModel
    is_active: bool
    components: list[CourseComponentResponse]

    model_config = ConfigDict(from_attributes=True)


class EnrollmentCreate(BaseModel):
    student_id: int
    course_id: int
    quantity: int = Field(default=1, ge=1, le=100)

    @model_validator(mode="after")
    def validate_quantity(self):
        return self


class EnrollmentActivateRequest(BaseModel):
    override_payment_check: bool = False
    override_reason: str | None = Field(default=None, max_length=500)


class EnrollmentCancelRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=500)


class EnrollmentResponse(BaseModel):
    id: int
    enrollment_number: str
    student_id: int
    student_name: str | None = None
    course_id: int
    course_code_snapshot: str
    course_name_snapshot: str
    unit_price_snapshot: Decimal
    quantity: int
    total_price: Decimal
    status: EnrollmentStatus
    payment_override_reason: str | None = None
    cancellation_reason: str | None = None
    created_at: datetime
    activated_at: datetime | None
    completed_at: datetime | None = None
    cancelled_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class EnrollmentListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[EnrollmentResponse]


class CreditBalanceResponse(BaseModel):
    component_id: int
    component_type: str
    label: str
    duration_minutes: int | None
    vehicle_type: str | None = None
    total_granted: int
    total_used: int
    balance: int
    reserved_for_upcoming: int = 0
    available_to_book: int


class CreditAdjustmentRequest(BaseModel):
    enrollment_component_id: int
    delta: int
    reason: CreditEntryReason
    notes: str = Field(min_length=2, max_length=500)
    idempotency_key: str | None = Field(default=None, max_length=150)

    @model_validator(mode="after")
    def validate_reason_and_delta(self):
        if self.delta == 0:
            raise ValueError("delta cannot be zero")
        if self.reason not in (
            CreditEntryReason.MANUAL_ADJUSTMENT,
            CreditEntryReason.REFUND,
        ):
            raise ValueError("Adjustment reason must be manual_adjustment or refund")
        return self


class CreditLedgerEntryResponse(BaseModel):
    id: int
    enrollment_id: int
    enrollment_component_id: int
    delta: int
    reason: CreditEntryReason
    notes: str | None
    idempotency_key: str | None
    created_by_id: int | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ExtraLessonPurchaseCreate(BaseModel):
    quantity: int = Field(ge=1, le=100)


class ExtraLessonPurchaseResponse(BaseModel):
    id: int
    enrollment_id: int
    enrollment_component_id: int
    quantity: int
    unit_price: Decimal
    total_price: Decimal
    status: ExtraLessonPurchaseStatus
    paid_at: datetime | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
