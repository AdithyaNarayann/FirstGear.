from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.licensing.models import LicenceStage, RTOTestOutcome


class LicenceCaseCreate(BaseModel):
    student_id: int
    enrollment_id: int | None = None
    rto_office: str = Field(default="MH12 Pune RTO", min_length=2, max_length=150)
    vehicle_class: str = Field(default="LMV", min_length=2, max_length=50)
    documents_submitted: bool = False
    ll_application_number: str | None = Field(default=None, max_length=80)
    ll_application_date: date | None = None
    notes: str | None = None


class LearnersLicenceRecordRequest(BaseModel):
    ll_number: str = Field(min_length=4, max_length=80)
    ll_issue_date: date
    documents_submitted: bool = True
    notes: str | None = None


class RTOTestBookRequest(BaseModel):
    test_date: datetime
    duration_minutes: int = Field(default=120, ge=30, le=360)
    rto_office: str | None = Field(default=None, max_length=150)
    vehicle_id: int | None = None
    require_school_vehicle: bool = True


class RTOTestResultRequest(BaseModel):
    outcome: RTOTestOutcome
    failure_reason: str | None = None
    retest_wait_days: int = Field(default=7, ge=1, le=60)


class DrivingLicenceRecordRequest(BaseModel):
    dl_number: str = Field(min_length=4, max_length=80)
    dl_issue_date: date
    dl_expiry_date: date | None = None
    dl_application_number: str | None = Field(default=None, max_length=80)
    notes: str | None = None


class LicenceCaseResponse(BaseModel):
    id: int
    student_id: int
    enrollment_id: int | None
    rto_office: str
    vehicle_class: str
    stage: LicenceStage
    documents_submitted: bool
    ll_application_number: str | None
    ll_application_date: date | None
    ll_number: str | None
    ll_issue_date: date | None
    ll_expiry_date: date | None
    dl_eligibility_date: date | None
    dl_application_number: str | None
    dl_number: str | None
    dl_issue_date: date | None
    dl_expiry_date: date | None
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class RTOTestAttemptResponse(BaseModel):
    id: int
    licence_case_id: int
    student_id: int
    attempt_number: int
    test_date: datetime
    rto_office: str
    practised_vehicle_id: int | None
    assigned_vehicle_id: int | None
    booking_id: int | None
    outcome: RTOTestOutcome
    failure_reason: str | None
    retest_eligible_from: date | None
    recorded_at: datetime | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
