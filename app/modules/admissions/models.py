import enum
from datetime import datetime, date

from sqlalchemy import (
    String, Date, Boolean, DateTime, Text,
    Enum, ForeignKey, func
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class EnquirySource(str, enum.Enum):
    PHONE = "phone"
    WALK_IN = "walk_in"
    WHATSAPP = "whatsapp"


class VehicleInterest(str, enum.Enum):
    TWO_WHEELER = "two_wheeler"
    CAR = "car"
    UNDECIDED = "undecided"


class LeadStatus(str, enum.Enum):
    NEW = "new"
    CONTACTED = "contacted"
    TRIAL_SCHEDULED = "trial_scheduled"
    TRIAL_COMPLETED = "trial_completed"
    CONVERTED = "converted"
    LOST = "lost"


class Lead(Base):
    __tablename__ = "leads"

    id: Mapped[int] = mapped_column(primary_key=True)

    full_name: Mapped[str] = mapped_column(
        String(150), nullable=False
    )

    phone: Mapped[str] = mapped_column(
        String(20), index=True, nullable=False
    )

    email: Mapped[str | None] = mapped_column(
        String(255), nullable=True
    )

    date_of_birth: Mapped[date | None] = mapped_column(
        Date, nullable=True
    )

    source: Mapped[EnquirySource] = mapped_column(
        Enum(EnquirySource, name="enquiry_source",
             values_callable=lambda e: [x.value for x in e]),
        nullable=False
    )

    vehicle_interest: Mapped[VehicleInterest] = mapped_column(
        Enum(VehicleInterest, name="vehicle_interest",
             values_callable=lambda e: [x.value for x in e]),
        nullable=False
    )

    has_learner_license: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    requested_trial: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    pickup_address: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    notes: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    status: Mapped[LeadStatus] = mapped_column(
        Enum(LeadStatus, name="lead_status",
             values_callable=lambda e: [x.value for x in e]),
        default=LeadStatus.NEW,
        nullable=False
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False
    )