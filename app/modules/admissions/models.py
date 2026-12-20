from datetime import date, datetime
import enum

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.modules.students.models import GenderPreference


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


class TrialResult(str, enum.Enum):
    PASSED = "passed"
    NEEDS_PRACTICE = "needs_practice"
    NOT_INTERESTED = "not_interested"
    NO_SHOW = "no_show"


class Lead(Base):
    __tablename__ = "leads"

    id: Mapped[int] = mapped_column(primary_key=True)

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)

    phone: Mapped[str] = mapped_column(String(20), index=True, nullable=False)

    email: Mapped[str | None] = mapped_column(String(255), nullable=True)

    date_of_birth: Mapped[date | None] = mapped_column(Date, nullable=True)

    source: Mapped[EnquirySource] = mapped_column(
        Enum(
            EnquirySource,
            name="enquiry_source",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    vehicle_interest: Mapped[VehicleInterest] = mapped_column(
        Enum(
            VehicleInterest,
            name="vehicle_interest",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    interested_course_id: Mapped[int | None] = mapped_column(
        ForeignKey("courses.id"),
        nullable=True,
    )

    has_learner_license: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    requested_trial: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    pickup_address: Mapped[str | None] = mapped_column(Text, nullable=True)

    preferred_schedule: Mapped[str | None] = mapped_column(
        String(150), nullable=True
    )

    preferred_instructor_gender: Mapped[GenderPreference] = mapped_column(
        Enum(
            GenderPreference,
            name="gender_preference",
            create_type=False,
            values_callable=lambda e: [x.value for x in e],
        ),
        default=GenderPreference.ANY,
        nullable=False,
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[LeadStatus] = mapped_column(
        Enum(
            LeadStatus,
            name="lead_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=LeadStatus.NEW,
        nullable=False,
    )

    assigned_staff_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )

    trial_result: Mapped[TrialResult | None] = mapped_column(
        Enum(
            TrialResult,
            name="trial_result",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=True,
    )

    trial_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    next_follow_up_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    converted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class LeadFollowUp(Base):
    __tablename__ = "lead_follow_ups"

    id: Mapped[int] = mapped_column(primary_key=True)

    lead_id: Mapped[int] = mapped_column(
        ForeignKey("leads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    staff_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    channel: Mapped[EnquirySource] = mapped_column(
        Enum(
            EnquirySource,
            name="enquiry_source",
            create_type=False,
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    notes: Mapped[str] = mapped_column(Text, nullable=False)

    next_follow_up_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
