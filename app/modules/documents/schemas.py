from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.documents.models import (
    DocumentOwnerType,
    DocumentType,
    UploadStatus,
    VerificationStatus,
)


class DocumentResponse(BaseModel):
    """Public metadata response; intentionally omits internal storage_key."""

    id: int
    owner_type: DocumentOwnerType
    owner_id: int
    student_id: int | None
    document_type: DocumentType
    original_filename: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    upload_status: UploadStatus
    verification_status: VerificationStatus
    verified_by_id: int | None
    verified_at: datetime | None
    rejection_reason: str | None
    expiry_date: date | None
    notes: str | None
    signer_name: str | None = None
    terms_version: str | None = None
    signed_at: datetime | None = None
    signature_channel: str | None = None
    uploaded_by_id: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DocumentVerifyRequest(BaseModel):
    status: VerificationStatus
    rejection_reason: str | None = Field(default=None, max_length=500)


class ESignEnrollmentRequest(BaseModel):
    signer_name: str = Field(min_length=2, max_length=150)
    accepted_terms: bool
    terms_version: str = Field(default="FG-ENR-TERMS-v2026.1", min_length=2, max_length=40)
    signature_channel: str = Field(default="student_portal", pattern="^(student_portal|in_person_kiosk)$")
    signature_data_url: str = Field(min_length=32)


class EnrollmentTermsResponse(BaseModel):
    enrollment_id: int
    enrollment_number: str
    student_id: int
    student_name: str
    course_name: str
    total_price: str
    included_govt_fee: str
    terms_version: str
    terms_text: str
    already_signed: bool
    signed_document_id: int | None = None
    signed_at: datetime | None = None
    signer_name: str | None = None


class StudentKycSlot(BaseModel):
    document_type: DocumentType
    label: str
    status: str  # valid | expired | pending | rejected | missing
    needs_collection: bool
    document_id: int | None = None
    original_filename: str | None = None
    expiry_date: date | None = None
    rejection_reason: str | None = None


class StudentKycStatusResponse(BaseModel):
    student_id: int
    student_name: str
    ready_for_enrolment_kyc: bool
    slots: list[StudentKycSlot]
