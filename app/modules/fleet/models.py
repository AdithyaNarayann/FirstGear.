from datetime import date, datetime
from decimal import Decimal
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.modules.instructors.models import VehicleCategory


class TransmissionType(str, enum.Enum):
    MANUAL = "manual"
    AUTOMATIC = "automatic"
    CVT = "cvt"
    NA = "na"


class FuelType(str, enum.Enum):
    PETROL = "petrol"
    DIESEL = "diesel"
    CNG = "cng"
    ELECTRIC = "electric"
    NA = "na"


class VehicleAvailabilityStatus(str, enum.Enum):
    AVAILABLE = "available"
    IN_MAINTENANCE = "in_maintenance"
    BREAKDOWN = "breakdown"
    UNAVAILABLE = "unavailable"


class MaintenanceType(str, enum.Enum):
    ROUTINE_SERVICE = "routine_service"
    REPAIR = "repair"
    BREAKDOWN = "breakdown"
    INSPECTION = "inspection"
    TYRE_BATTERY = "tyre_battery"
    OTHER = "other"


class MaintenanceStatus(str, enum.Enum):
    SCHEDULED = "scheduled"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class FineStatus(str, enum.Enum):
    UNPAID = "unpaid"
    DISPUTED = "disputed"
    PAID = "paid"
    WAIVED = "waived"


class VehicleExpenseCategory(str, enum.Enum):
    FUEL = "fuel"
    SERVICING = "servicing"
    REPAIR = "repair"
    INSURANCE = "insurance"
    MAINTENANCE = "maintenance"
    FINE = "fine"
    TAX_PERMIT = "tax_permit"
    OTHER = "other"


class Vehicle(Base):
    __tablename__ = "vehicles"

    __table_args__ = (
        CheckConstraint("odometer_km >= 0", name="ck_vehicle_odometer_nonneg"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    registration_number: Mapped[str] = mapped_column(
        String(30), unique=True, nullable=False, index=True
    )

    vehicle_type: Mapped[VehicleCategory] = mapped_column(
        Enum(
            VehicleCategory,
            name="vehicle_category",
            create_type=False,
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    brand: Mapped[str] = mapped_column(String(80), nullable=False)

    model: Mapped[str] = mapped_column(String(80), nullable=False)

    transmission_type: Mapped[TransmissionType] = mapped_column(
        Enum(
            TransmissionType,
            name="transmission_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    fuel_type: Mapped[FuelType] = mapped_column(
        Enum(
            FuelType,
            name="fuel_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    is_dual_control: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    availability_status: Mapped[VehicleAvailabilityStatus] = mapped_column(
        Enum(
            VehicleAvailabilityStatus,
            name="vehicle_availability_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=VehicleAvailabilityStatus.AVAILABLE,
        nullable=False,
        index=True,
    )

    insurance_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    registration_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    puc_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    fitness_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    service_due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    service_due_odometer_km: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )

    odometer_km: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class VehicleAvailabilityBlock(Base):
    __tablename__ = "vehicle_availability_blocks"

    __table_args__ = (
        CheckConstraint(
            "end_time > start_time", name="ck_vehicle_block_range_valid"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    start_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    end_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    reason: Mapped[str] = mapped_column(String(200), nullable=False)

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class VehicleMaintenanceRecord(Base):
    __tablename__ = "vehicle_maintenance_records"

    __table_args__ = (
        CheckConstraint("cost >= 0", name="ck_maintenance_cost_nonneg"),
        CheckConstraint(
            "estimated_cost >= 0", name="ck_maintenance_estimated_cost_nonneg"
        ),
        CheckConstraint(
            "scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR scheduled_end_at > scheduled_start_at",
            name="ck_maintenance_schedule_range_valid",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id"), nullable=False, index=True
    )

    maintenance_type: Mapped[MaintenanceType] = mapped_column(
        Enum(
            MaintenanceType,
            name="maintenance_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    status: Mapped[MaintenanceStatus] = mapped_column(
        Enum(
            MaintenanceStatus,
            name="maintenance_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=MaintenanceStatus.SCHEDULED,
        nullable=False,
    )

    is_breakdown: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    reported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    scheduled_start_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    scheduled_end_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    odometer_km: Mapped[int | None] = mapped_column(Integer, nullable=True)

    estimated_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), default=Decimal("0.00"), nullable=False
    )

    vendor_name: Mapped[str | None] = mapped_column(String(150), nullable=True)

    description: Mapped[str] = mapped_column(Text, nullable=False)

    completion_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    receipt_document_id: Mapped[int | None] = mapped_column(
        ForeignKey("documents.id"), nullable=True
    )

    availability_block_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicle_availability_blocks.id"), nullable=True
    )

    reported_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class VehicleFuelLog(Base):
    __tablename__ = "vehicle_fuel_logs"

    __table_args__ = (
        CheckConstraint("litres > 0", name="ck_fuel_litres_positive"),
        CheckConstraint("cost > 0", name="ck_fuel_cost_positive"),
        CheckConstraint("odometer_km >= 0", name="ck_fuel_odometer_nonneg"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id"), nullable=False, index=True
    )

    logged_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    litres: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)

    cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    odometer_km: Mapped[int] = mapped_column(Integer, nullable=False)

    fuel_station: Mapped[str | None] = mapped_column(String(150), nullable=True)

    filled_by_instructor_id: Mapped[int | None] = mapped_column(
        ForeignKey("instructors.id"), nullable=True
    )

    recorded_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class TrafficFine(Base):
    __tablename__ = "traffic_fines"

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_traffic_fine_amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id"), nullable=False, index=True
    )

    violation_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    challan_number: Mapped[str | None] = mapped_column(
        String(80), unique=True, nullable=True
    )

    violation_type: Mapped[str] = mapped_column(String(150), nullable=False)

    location: Mapped[str | None] = mapped_column(String(200), nullable=True)

    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    status: Mapped[FineStatus] = mapped_column(
        Enum(
            FineStatus,
            name="fine_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=FineStatus.UNPAID,
        nullable=False,
    )

    attributed_lesson_id: Mapped[int | None] = mapped_column(
        ForeignKey("lesson_bookings.id"), nullable=True, index=True
    )

    attributed_instructor_id: Mapped[int | None] = mapped_column(
        ForeignKey("instructors.id"), nullable=True, index=True
    )

    attributed_student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id"), nullable=True
    )

    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    recorded_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class VehicleExpense(Base):
    __tablename__ = "vehicle_expenses"

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_vehicle_expense_amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id"), nullable=False, index=True
    )

    category: Mapped[VehicleExpenseCategory] = mapped_column(
        Enum(
            VehicleExpenseCategory,
            name="vehicle_expense_category",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    incurred_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    description: Mapped[str] = mapped_column(Text, nullable=False)

    vendor_name: Mapped[str | None] = mapped_column(String(150), nullable=True)

    reference_number: Mapped[str | None] = mapped_column(
        String(80), nullable=True
    )

    maintenance_record_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicle_maintenance_records.id"), nullable=True, unique=True
    )

    fuel_log_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicle_fuel_logs.id"), nullable=True, unique=True
    )

    traffic_fine_id: Mapped[int | None] = mapped_column(
        ForeignKey("traffic_fines.id"), nullable=True, unique=True
    )

    recorded_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
