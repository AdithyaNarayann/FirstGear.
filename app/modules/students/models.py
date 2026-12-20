from datetime import date, datetime
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class GuardianRelationship(str, enum.Enum):
    FATHER = "father"
    MOTHER = "mother"
    LEGAL_GUARDIAN = "legal_guardian"
    OTHER = "other"


class StudentLicenceStatus(str, enum.Enum):
    NONE = "none"
    LL_APPLIED = "ll_applied"
    LL_ISSUED = "ll_issued"
    DL_APPLIED = "dl_applied"
    DL_ISSUED = "dl_issued"
    EXPIRED = "expired"


class GenderPreference(str, enum.Enum):
    ANY = "any"
    FEMALE = "female"
    MALE = "male"


class Student(Base):
    __tablename__ = "students"

    __table_args__ = (
        CheckConstraint(
            "date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE",
            name="ck_student_dob_not_future",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    lead_id: Mapped[int | None] = mapped_column(
        ForeignKey("leads.id"),
        unique=True,
        nullable=True,
    )

    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"),
        unique=True,
        nullable=True,
    )

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)

    phone: Mapped[str] = mapped_column(String(20), nullable=False, index=True)

    email: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)

    date_of_birth: Mapped[date | None] = mapped_column(Date, nullable=True)

    address: Mapped[str | None] = mapped_column(Text, nullable=True)

    pickup_address: Mapped[str | None] = mapped_column(Text, nullable=True)

    requires_pickup: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    has_learner_license: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    licence_status: Mapped[StudentLicenceStatus] = mapped_column(
        Enum(
            StudentLicenceStatus,
            name="student_licence_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=StudentLicenceStatus.NONE,
        nullable=False,
    )

    preferred_instructor_gender: Mapped[GenderPreference] = mapped_column(
        Enum(
            GenderPreference,
            name="gender_preference",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=GenderPreference.ANY,
        nullable=False,
    )

    emergency_contact_name: Mapped[str | None] = mapped_column(
        String(150), nullable=True
    )

    emergency_contact_phone: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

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


class Guardian(Base):
    __tablename__ = "guardians"

    id: Mapped[int] = mapped_column(primary_key=True)

    # One guardian account can be linked to multiple students.
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"),
        unique=True,
        nullable=True,
    )

    full_name: Mapped[str] = mapped_column(String(150), nullable=False)

    phone: Mapped[str] = mapped_column(String(20), nullable=False)

    email: Mapped[str | None] = mapped_column(String(255), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class StudentGuardian(Base):
    __tablename__ = "student_guardians"

    __table_args__ = (
        UniqueConstraint("student_id", "guardian_id", name="uq_student_guardian"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    guardian_id: Mapped[int] = mapped_column(
        ForeignKey("guardians.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    relationship_type: Mapped[GuardianRelationship] = mapped_column(
        Enum(
            GuardianRelationship,
            name="guardian_relationship",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    can_view_progress: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )

    can_receive_notifications: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )

    can_view_payments: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    can_view_bookings: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )

    can_view_documents: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
