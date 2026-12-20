from datetime import date, datetime
import enum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DocumentOwnerType(str, enum.Enum):
    STUDENT = "student"
    VEHICLE = "vehicle"
    INSTRUCTOR = "instructor"
    ENROLLMENT = "enrollment"


class DocumentType(str, enum.Enum):
    IDENTITY_PROOF = "identity_proof"
    ADDRESS_PROOF = "address_proof"
    PHOTOGRAPH = "photograph"
    LEARNERS_LICENCE = "learners_licence"
    DRIVING_LICENCE = "driving_licence"
    SIGNED_ENROLMENT_FORM = "signed_enrolment_form"
    VEHICLE_INSURANCE = "vehicle_insurance"
    VEHICLE_RC = "vehicle_rc"
    VEHICLE_PUC = "vehicle_puc"
    OTHER = "other"


class UploadStatus(str, enum.Enum):
    UPLOADED = "uploaded"
    FAILED = "failed"


class VerificationStatus(str, enum.Enum):
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"


class Document(Base):
    __tablename__ = "documents"

    __table_args__ = (
        CheckConstraint(
            "file_size_bytes >= 0", name="ck_document_size_nonneg"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    owner_type: Mapped[DocumentOwnerType] = mapped_column(
        Enum(
            DocumentOwnerType,
            name="document_owner_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    owner_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)

    student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    document_type: Mapped[DocumentType] = mapped_column(
        Enum(
            DocumentType,
            name="document_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
        index=True,
    )

    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)

    content_type: Mapped[str] = mapped_column(String(120), nullable=False)

    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    storage_key: Mapped[str] = mapped_column(
        String(255), unique=True, nullable=False
    )

    checksum_sha256: Mapped[str] = mapped_column(String(64), nullable=False)

    upload_status: Mapped[UploadStatus] = mapped_column(
        Enum(
            UploadStatus,
            name="upload_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=UploadStatus.UPLOADED,
        nullable=False,
    )

    verification_status: Mapped[VerificationStatus] = mapped_column(
        Enum(
            VerificationStatus,
            name="verification_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=VerificationStatus.PENDING,
        nullable=False,
        index=True,
    )

    verified_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    signer_name: Mapped[str | None] = mapped_column(String(150), nullable=True)

    terms_version: Mapped[str | None] = mapped_column(String(40), nullable=True)

    signed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    signature_channel: Mapped[str | None] = mapped_column(String(40), nullable=True)

    uploaded_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
