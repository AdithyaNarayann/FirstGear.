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
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class InstructorGender(str, enum.Enum):
    FEMALE = "female"
    MALE = "male"
    OTHER = "other"


class EmploymentStatus(str, enum.Enum):
    ACTIVE = "active"
    ON_LEAVE = "on_leave"
    INACTIVE = "inactive"


class CompensationModel(str, enum.Enum):
    HOURLY = "hourly"
    PER_LESSON = "per_lesson"


class VehicleCategory(str, enum.Enum):
    SCOOTER = "scooter"
    DUAL_CONTROL_CAR = "dual_control_car"
    SIMULATOR = "simulator"
    OTHER = "other"


class Instructor(Base):
    __tablename__ = "instructors"

    __table_args__ = (
        CheckConstraint(
            "experience_years >= 0", name="ck_instructor_experience_nonneg"
        ),
        CheckConstraint(
            "compensation_rate > 0", name="ck_instructor_comp_rate_positive"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), unique=True, nullable=False
    )

    employee_code: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)

    phone: Mapped[str] = mapped_column(String(20), nullable=False, index=True)

    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)

    gender: Mapped[InstructorGender] = mapped_column(
        Enum(
            InstructorGender,
            name="instructor_gender",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    employment_status: Mapped[EmploymentStatus] = mapped_column(
        Enum(
            EmploymentStatus,
            name="employment_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=EmploymentStatus.ACTIVE,
        nullable=False,
    )

    licence_number: Mapped[str] = mapped_column(String(60), nullable=False)

    licence_expiry: Mapped[date] = mapped_column(Date, nullable=False)

    experience_years: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False
    )

    joining_date: Mapped[date] = mapped_column(Date, nullable=False)

    compensation_model: Mapped[CompensationModel] = mapped_column(
        Enum(
            CompensationModel,
            name="compensation_model",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=CompensationModel.HOURLY,
        nullable=False,
    )

    compensation_rate: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class InstructorVehicleCategory(Base):
    __tablename__ = "instructor_vehicle_categories"

    __table_args__ = (
        UniqueConstraint(
            "instructor_id",
            "vehicle_category",
            name="uq_instructor_vehicle_category",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    vehicle_category: Mapped[VehicleCategory] = mapped_column(
        Enum(
            VehicleCategory,
            name="vehicle_category",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )
