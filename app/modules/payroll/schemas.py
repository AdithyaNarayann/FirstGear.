from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.payroll.models import PayrollStatus


class PayrollGenerateRequest(BaseModel):
    instructor_id: int
    period_start: date
    period_end: date
    adjustments_amount: Decimal = Field(default=Decimal("0.00"))
    adjustment_notes: str | None = None

    @model_validator(mode="after")
    def validate_period(self):
        if self.period_end < self.period_start:
            raise ValueError("period_end must be on or after period_start")
        return self


class PayrollAdjustRequest(BaseModel):
    adjustments_amount: Decimal
    adjustment_notes: str = Field(min_length=2, max_length=500)


class PayrollPayRequest(BaseModel):
    payment_reference: str = Field(min_length=2, max_length=100)


class PayrollLessonItemResponse(BaseModel):
    id: int
    booking_id: int
    duration_minutes: int
    amount: Decimal

    model_config = ConfigDict(from_attributes=True)


class PayrollResponse(BaseModel):
    id: int
    payroll_number: str
    instructor_id: int
    period_start: date
    period_end: date
    completed_lessons_count: int
    total_teaching_minutes: int
    total_teaching_hours: Decimal
    compensation_model_snapshot: str
    rate_snapshot: Decimal
    gross_amount: Decimal
    adjustments_amount: Decimal
    adjustment_notes: str | None
    net_amount: Decimal
    status: PayrollStatus
    paid_at: datetime | None
    payment_reference: str | None
    created_at: datetime
    items: list[PayrollLessonItemResponse] = []

    model_config = ConfigDict(from_attributes=True)
