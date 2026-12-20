from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.fleet.models import (
    FineStatus,
    FuelType,
    MaintenanceStatus,
    MaintenanceType,
    TransmissionType,
    VehicleAvailabilityStatus,
    VehicleExpenseCategory,
)
from app.modules.instructors.models import VehicleCategory


class VehicleCreate(BaseModel):
    registration_number: str = Field(min_length=4, max_length=30)
    vehicle_type: VehicleCategory
    brand: str = Field(min_length=1, max_length=80)
    model: str = Field(min_length=1, max_length=80)
    transmission_type: TransmissionType
    fuel_type: FuelType
    is_dual_control: bool = False
    insurance_expiry: date | None = None
    registration_expiry: date | None = None
    puc_expiry: date | None = None
    fitness_expiry: date | None = None
    service_due_date: date | None = None
    service_due_odometer_km: int | None = Field(default=None, ge=0)
    odometer_km: int = Field(default=0, ge=0)
    notes: str | None = None


class VehicleUpdate(BaseModel):
    brand: str | None = Field(default=None, min_length=1, max_length=80)
    model: str | None = Field(default=None, min_length=1, max_length=80)
    transmission_type: TransmissionType | None = None
    fuel_type: FuelType | None = None
    is_dual_control: bool | None = None
    is_active: bool | None = None
    availability_status: VehicleAvailabilityStatus | None = None
    insurance_expiry: date | None = None
    registration_expiry: date | None = None
    puc_expiry: date | None = None
    fitness_expiry: date | None = None
    service_due_date: date | None = None
    service_due_odometer_km: int | None = Field(default=None, ge=0)
    odometer_km: int | None = Field(default=None, ge=0)
    notes: str | None = None


class VehicleResponse(BaseModel):
    id: int
    registration_number: str
    vehicle_type: VehicleCategory
    brand: str
    model: str
    transmission_type: TransmissionType
    fuel_type: FuelType
    is_dual_control: bool
    is_active: bool
    availability_status: VehicleAvailabilityStatus
    insurance_expiry: date | None
    registration_expiry: date | None
    puc_expiry: date | None
    fitness_expiry: date | None
    service_due_date: date | None
    service_due_odometer_km: int | None
    odometer_km: int
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class VehicleAvailabilityBlockCreate(BaseModel):
    start_time: datetime
    end_time: datetime
    reason: str = Field(min_length=2, max_length=200)

    @model_validator(mode="after")
    def validate_range(self):
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class VehicleAvailabilityBlockResponse(BaseModel):
    id: int
    vehicle_id: int
    start_time: datetime
    end_time: datetime
    reason: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class MaintenanceCreate(BaseModel):
    maintenance_type: MaintenanceType
    description: str = Field(min_length=2, max_length=2000)
    odometer_km: int | None = Field(default=None, ge=0)
    estimated_cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    vendor_name: str | None = Field(default=None, max_length=150)
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    mark_vehicle_in_maintenance: bool = True

    @model_validator(mode="after")
    def validate_schedule_window(self):
        if (self.scheduled_start_at is None) ^ (self.scheduled_end_at is None):
            raise ValueError(
                "Provide both scheduled_start_at and scheduled_end_at when scheduling a maintenance window"
            )
        if (
            self.scheduled_start_at is not None
            and self.scheduled_end_at is not None
            and self.scheduled_end_at <= self.scheduled_start_at
        ):
            raise ValueError("scheduled_end_at must be after scheduled_start_at")
        return self


class MaintenanceCompleteRequest(BaseModel):
    cost: Decimal | None = Field(default=None, ge=0)
    odometer_km: int | None = Field(default=None, ge=0)
    vendor_name: str | None = Field(default=None, max_length=150)
    notes: str | None = None
    next_service_due_date: date | None = None
    next_service_due_odometer_km: int | None = Field(default=None, ge=0)
    receipt_document_id: int | None = None
    mark_vehicle_available: bool = True


class MaintenanceResponse(BaseModel):
    id: int
    vehicle_id: int
    maintenance_type: MaintenanceType
    status: MaintenanceStatus
    is_breakdown: bool
    reported_at: datetime
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    started_at: datetime | None
    completed_at: datetime | None
    odometer_km: int | None
    estimated_cost: Decimal = Decimal("0.00")
    cost: Decimal
    vendor_name: str | None
    description: str
    completion_notes: str | None = None
    receipt_document_id: int | None = None
    availability_block_id: int | None = None
    affected_booking_ids: list[int] = Field(default_factory=list)
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class BreakdownReportRequest(BaseModel):
    description: str = Field(min_length=2, max_length=2000)
    odometer_km: int | None = Field(default=None, ge=0)
    auto_reassign_upcoming: bool = True


class BreakdownReportResponse(BaseModel):
    vehicle_id: int
    maintenance_record: MaintenanceResponse
    affected_bookings_count: int
    reassigned_booking_ids: list[int]
    unassigned_booking_ids: list[int]


class FuelLogCreate(BaseModel):
    logged_at: datetime | None = None
    litres: Decimal = Field(gt=0)
    cost: Decimal = Field(gt=0)
    odometer_km: int = Field(ge=0)
    fuel_station: str | None = Field(default=None, max_length=150)
    filled_by_instructor_id: int | None = None
    notes: str | None = None


class FuelLogResponse(BaseModel):
    id: int
    vehicle_id: int
    logged_at: datetime
    litres: Decimal
    cost: Decimal
    odometer_km: int
    fuel_station: str | None
    filled_by_instructor_id: int | None
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TrafficFineCreate(BaseModel):
    violation_at: datetime
    challan_number: str | None = Field(default=None, max_length=80)
    violation_type: str = Field(min_length=2, max_length=150)
    location: str | None = Field(default=None, max_length=200)
    amount: Decimal = Field(gt=0)
    status: FineStatus = FineStatus.UNPAID
    notes: str | None = None


class TrafficFineResponse(BaseModel):
    id: int
    vehicle_id: int
    violation_at: datetime
    challan_number: str | None
    violation_type: str
    location: str | None
    amount: Decimal
    status: FineStatus
    attributed_lesson_id: int | None
    attributed_instructor_id: int | None
    attributed_student_id: int | None
    paid_at: datetime | None
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class VehicleExpenseCreate(BaseModel):
    category: VehicleExpenseCategory
    amount: Decimal = Field(gt=0)
    incurred_on: date
    description: str = Field(min_length=2, max_length=1000)
    vendor_name: str | None = Field(default=None, max_length=150)
    reference_number: str | None = Field(default=None, max_length=80)


class VehicleExpenseResponse(BaseModel):
    id: int
    vehicle_id: int
    category: VehicleExpenseCategory
    amount: Decimal
    incurred_on: date
    description: str
    vendor_name: str | None
    reference_number: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class VehicleOperatingCostSummary(BaseModel):
    vehicle_id: int | None
    start_date: date | None
    end_date: date | None
    total_cost: Decimal
    by_category: dict[str, Decimal]
