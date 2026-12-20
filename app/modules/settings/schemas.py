from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class SchoolSettingsResponse(BaseModel):
    id: int
    school_name: str
    extra_lesson_price: Decimal
    default_tax_rate_percent: Decimal
    min_activation_payment_percent: Decimal
    operating_start_hour: int
    operating_end_hour: int
    cancellation_cutoff_hours: int
    reminder_lead_hours: int
    pickup_buffer_minutes: int
    updated_by_id: int | None
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SchoolSettingsUpdate(BaseModel):
    school_name: str | None = Field(default=None, min_length=2, max_length=150)
    extra_lesson_price: Decimal | None = Field(default=None, ge=0, le=50000)
    default_tax_rate_percent: Decimal | None = Field(default=None, ge=0, le=100)
    min_activation_payment_percent: Decimal | None = Field(default=None, ge=0, le=100)
    operating_start_hour: int | None = Field(default=None, ge=0, le=23)
    operating_end_hour: int | None = Field(default=None, ge=1, le=24)
    cancellation_cutoff_hours: int | None = Field(default=None, ge=0, le=72)
    reminder_lead_hours: int | None = Field(default=None, ge=1, le=168)
    pickup_buffer_minutes: int | None = Field(default=None, ge=0, le=120)

    @model_validator(mode="after")
    def validate_hours(self):
        if (
            self.operating_start_hour is not None
            and self.operating_end_hour is not None
            and self.operating_end_hour <= self.operating_start_hour
        ):
            raise ValueError("operating_end_hour must be after operating_start_hour")
        return self
