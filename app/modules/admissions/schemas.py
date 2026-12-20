from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.modules.admissions.models import (
    EnquirySource,
    LeadStatus,
    TrialResult,
    VehicleInterest,
)
from app.modules.students.models import GenderPreference


class LeadCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=20)
    email: EmailStr | None = None
    date_of_birth: date | None = None

    source: EnquirySource
    vehicle_interest: VehicleInterest
    interested_course_id: int | None = None

    has_learner_license: bool = False
    requested_trial: bool = False

    pickup_address: str | None = None
    preferred_schedule: str | None = Field(default=None, max_length=150)
    preferred_instructor_gender: GenderPreference = GenderPreference.ANY
    notes: str | None = None
    assigned_staff_id: int | None = None
    next_follow_up_at: datetime | None = None


class LeadUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, min_length=7, max_length=20)
    email: EmailStr | None = None
    date_of_birth: date | None = None
    vehicle_interest: VehicleInterest | None = None
    interested_course_id: int | None = None
    has_learner_license: bool | None = None
    requested_trial: bool | None = None
    pickup_address: str | None = None
    preferred_schedule: str | None = Field(default=None, max_length=150)
    preferred_instructor_gender: GenderPreference | None = None
    notes: str | None = None
    assigned_staff_id: int | None = None
    next_follow_up_at: datetime | None = None


class LeadResponse(BaseModel):
    id: int
    full_name: str
    phone: str
    email: EmailStr | None
    date_of_birth: date | None
    source: EnquirySource
    vehicle_interest: VehicleInterest
    interested_course_id: int | None
    has_learner_license: bool
    requested_trial: bool
    pickup_address: str | None
    preferred_schedule: str | None
    preferred_instructor_gender: GenderPreference
    notes: str | None
    status: LeadStatus
    assigned_staff_id: int | None
    trial_result: TrialResult | None
    trial_notes: str | None
    next_follow_up_at: datetime | None
    converted_at: datetime | None
    created_by_id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LeadListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[LeadResponse]


class LeadStatusUpdate(BaseModel):
    status: LeadStatus


class LeadFollowUpCreate(BaseModel):
    channel: EnquirySource
    notes: str = Field(min_length=1, max_length=2000)
    next_follow_up_at: datetime | None = None


class LeadFollowUpResponse(BaseModel):
    id: int
    lead_id: int
    staff_user_id: int
    channel: EnquirySource
    notes: str
    next_follow_up_at: datetime | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TrialScheduleRequest(BaseModel):
    start_time: datetime
    duration_minutes: int = Field(default=30, ge=15, le=90)
    vehicle_type: str | None = None
    instructor_id: int | None = None
    vehicle_id: int | None = None
    preferred_instructor_gender: str | None = None
    pickup_required: bool = False
    pickup_address: str | None = None


class TrialResultRequest(BaseModel):
    booking_id: int | None = None
    result: TrialResult
    notes: str | None = None


class EnquiryMetricsResponse(BaseModel):
    total_enquiries: int
    by_status: dict[str, int]
    by_source: dict[str, int]
    converted_count: int
    conversion_rate_percent: float
