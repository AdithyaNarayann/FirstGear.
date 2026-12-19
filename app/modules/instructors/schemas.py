from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.modules.instructors.models import (
    CompensationModel,
    EmploymentStatus,
    InstructorGender,
    VehicleCategory,
)


class InstructorCreate(BaseModel):
    user_id: int | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)
    employee_code: str | None = Field(default=None, max_length=40)
    full_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=20)
    email: EmailStr
    gender: InstructorGender
    licence_number: str = Field(min_length=3, max_length=60)
    licence_expiry: date
    experience_years: int = Field(default=0, ge=0, le=60)
    joining_date: date
    compensation_model: CompensationModel = CompensationModel.HOURLY
    compensation_rate: Decimal = Field(gt=0)
    vehicle_categories: list[VehicleCategory] = Field(min_length=1)


class InstructorUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, min_length=7, max_length=20)
    gender: InstructorGender | None = None
    employment_status: EmploymentStatus | None = None
    licence_number: str | None = Field(default=None, min_length=3, max_length=60)
    licence_expiry: date | None = None
    experience_years: int | None = Field(default=None, ge=0, le=60)
    compensation_model: CompensationModel | None = None
    compensation_rate: Decimal | None = Field(default=None, gt=0)
    is_active: bool | None = None


class InstructorCategoriesUpdate(BaseModel):
    vehicle_categories: list[VehicleCategory] = Field(min_length=1)


class InstructorResponse(BaseModel):
    id: int
    user_id: int
    employee_code: str
    full_name: str
    phone: str | None = None
    email: EmailStr | None = None
    gender: InstructorGender
    employment_status: EmploymentStatus
    licence_number: str | None = None
    licence_expiry: date | None = None
    experience_years: int
    joining_date: date
    compensation_model: CompensationModel | None = None
    compensation_rate: Decimal | None = None
    is_active: bool
    vehicle_categories: list[VehicleCategory]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class InstructorListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[InstructorResponse]


class InstructorTeachingHoursResponse(BaseModel):
    instructor_id: int
    completed_lessons: int
    total_minutes: int
    total_hours: Decimal
