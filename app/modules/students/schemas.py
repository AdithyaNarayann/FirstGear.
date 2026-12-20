from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.modules.students.models import (
    GenderPreference,
    GuardianRelationship,
    StudentLicenceStatus,
)


class StudentCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=20)
    email: EmailStr | None = None
    date_of_birth: date | None = None
    address: str | None = None
    pickup_address: str | None = None
    requires_pickup: bool = False
    has_learner_license: bool = False
    licence_status: StudentLicenceStatus = StudentLicenceStatus.NONE
    preferred_instructor_gender: GenderPreference = GenderPreference.ANY
    emergency_contact_name: str | None = Field(default=None, max_length=150)
    emergency_contact_phone: str | None = Field(default=None, max_length=20)


class StudentResponse(BaseModel):
    id: int
    lead_id: int | None
    user_id: int | None
    full_name: str
    phone: str
    email: EmailStr | None
    date_of_birth: date | None
    address: str | None
    pickup_address: str | None
    requires_pickup: bool
    has_learner_license: bool
    licence_status: StudentLicenceStatus
    preferred_instructor_gender: GenderPreference
    emergency_contact_name: str | None
    emergency_contact_phone: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class StudentUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, min_length=7, max_length=20)
    email: EmailStr | None = None
    date_of_birth: date | None = None
    address: str | None = None
    pickup_address: str | None = None
    requires_pickup: bool | None = None
    has_learner_license: bool | None = None
    licence_status: StudentLicenceStatus | None = None
    preferred_instructor_gender: GenderPreference | None = None
    emergency_contact_name: str | None = Field(default=None, max_length=150)
    emergency_contact_phone: str | None = Field(default=None, max_length=20)
    is_active: bool | None = None


class StudentSelfUpdate(BaseModel):
    phone: str | None = Field(default=None, min_length=7, max_length=20)
    address: str | None = None
    pickup_address: str | None = None
    requires_pickup: bool | None = None
    preferred_instructor_gender: GenderPreference | None = None
    emergency_contact_name: str | None = Field(default=None, max_length=150)
    emergency_contact_phone: str | None = Field(default=None, max_length=20)


class StudentListResponse(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[StudentResponse]


class AccountCandidateResponse(BaseModel):
    id: int
    email: EmailStr
    full_name: str
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class GuardianCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=20)
    email: EmailStr | None = None
    relationship_type: GuardianRelationship
    parent_user_id: int | None = None
    is_primary: bool = False
    can_view_progress: bool = True
    can_receive_notifications: bool = True
    can_view_payments: bool = False
    can_view_bookings: bool = True
    can_view_documents: bool = False


class GuardianUpdate(BaseModel):
    relationship_type: GuardianRelationship | None = None
    is_primary: bool | None = None
    can_view_progress: bool | None = None
    can_receive_notifications: bool | None = None
    can_view_payments: bool | None = None
    can_view_bookings: bool | None = None
    can_view_documents: bool | None = None


class GuardianResponse(BaseModel):
    guardian_id: int
    user_id: int | None = None
    full_name: str
    phone: str
    email: EmailStr | None
    relationship_type: GuardianRelationship
    is_primary: bool
    can_view_progress: bool
    can_receive_notifications: bool
    can_view_payments: bool
    can_view_bookings: bool
    can_view_documents: bool


class StudentAccountLink(BaseModel):
    user_id: int


class StudentEligibilityResponse(BaseModel):
    student_id: int
    date_of_birth: date | None
    age_years: int | None
    eligible_two_wheeler: bool
    eligible_car: bool
    notes: str | None = None
