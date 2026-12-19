from datetime import datetime, date
from pydantic import BaseModel, EmailStr, Field, ConfigDict

from app.modules.admissions.models import (
    EnquirySource,
    VehicleInterest,
    LeadStatus,
)


class LeadCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=20)
    email: EmailStr | None = None
    date_of_birth: date | None = None

    source: EnquirySource
    vehicle_interest: VehicleInterest

    has_learner_license: bool = False
    requested_trial: bool = False

    pickup_address: str | None = None
    notes: str | None = None


class LeadResponse(BaseModel):
    id: int
    full_name: str
    phone: str
    email: EmailStr | None
    source: EnquirySource
    vehicle_interest: VehicleInterest
    status: LeadStatus
    created_by_id: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
    
class LeadListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[LeadResponse]
    
class LeadStatusUpdate(BaseModel):
    status: LeadStatus