from datetime import date, datetime, time

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.instructors.models import InstructorGender
from app.modules.scheduling.models import (
    LeaveStatus,
    LeaveType,
    LessonBookingStatus,
    LessonSessionType,
    ShiftType,
)


class ShiftCreate(BaseModel):
    instructor_id: int
    shift_type: ShiftType
    day_of_week: int | None = Field(default=None, ge=0, le=6)
    shift_date: date | None = None
    start_time: time
    end_time: time

    @model_validator(mode="after")
    def validate_shift(self):
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        if self.day_of_week is None and self.shift_date is None:
            raise ValueError("Provide either day_of_week or shift_date")
        return self


class ShiftResponse(BaseModel):
    id: int
    instructor_id: int
    shift_type: ShiftType
    day_of_week: int | None
    shift_date: date | None
    start_time: time
    end_time: time
    is_active: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LeaveCreate(BaseModel):
    instructor_id: int
    leave_type: LeaveType
    start_at: datetime
    end_at: datetime
    reason: str = Field(min_length=2, max_length=1000)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        return self


class InstructorLeaveSelfRequest(BaseModel):
    leave_type: LeaveType
    start_at: datetime
    end_at: datetime
    reason: str = Field(min_length=2, max_length=1000)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        return self


class LeaveReviewRequest(BaseModel):
    approve: bool


class LeaveResponse(BaseModel):
    id: int
    instructor_id: int
    leave_type: LeaveType
    start_at: datetime
    end_at: datetime
    status: LeaveStatus
    reason: str
    approved_by_id: int | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class HolidayCreate(BaseModel):
    holiday_date: date
    name: str = Field(min_length=2, max_length=150)
    is_closed: bool = True


class HolidayResponse(BaseModel):
    id: int
    holiday_date: date
    name: str
    is_closed: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AvailableSlotItem(BaseModel):
    start_time: datetime
    end_time: datetime
    available_instructor_ids: list[int]
    available_vehicle_ids: list[int]


class BookingCreate(BaseModel):
    enrollment_id: int
    enrollment_component_id: int | None = None
    start_time: datetime
    instructor_id: int | None = None
    vehicle_id: int | None = None
    pickup_required: bool = False
    pickup_address: str | None = None
    preferred_instructor_gender: InstructorGender | None = None


class BookingRescheduleRequest(BaseModel):
    new_start_time: datetime
    instructor_id: int | None = None
    vehicle_id: int | None = None
    notes: str | None = None


class BookingCancelRequest(BaseModel):
    reason: str = Field(default="Cancelled by request", min_length=2, max_length=500)


class BookingResponse(BaseModel):
    id: int
    booking_number: str
    is_trial: bool
    lead_id: int | None
    lead_name: str | None = None
    student_id: int | None
    student_name: str | None = None
    enrollment_id: int | None
    enrollment_component_id: int | None
    session_type: LessonSessionType
    instructor_id: int | None
    instructor_name: str | None = None
    vehicle_id: int | None
    vehicle_label: str | None = None
    start_time: datetime
    end_time: datetime
    status: LessonBookingStatus
    pickup_required: bool
    pickup_address: str | None
    preferred_instructor_gender: str | None
    credit_consumed: bool
    needs_reassignment: bool
    cancelled_at: datetime | None
    cancellation_reason: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class BookingListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[BookingResponse]


class BookingEventResponse(BaseModel):
    id: int
    booking_id: int
    event_type: str
    actor_user_id: int | None
    previous_start_time: datetime | None
    previous_end_time: datetime | None
    new_start_time: datetime | None
    new_end_time: datetime | None
    previous_instructor_id: int | None
    new_instructor_id: int | None
    previous_vehicle_id: int | None
    new_vehicle_id: int | None
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
