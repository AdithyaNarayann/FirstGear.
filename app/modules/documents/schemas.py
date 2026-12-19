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
    uploaded_by_id: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DocumentVerifyRequest(BaseModel):
    status: VerificationStatus
    rejection_reason: str | None = Field(default=None, max_length=500)


class ESignEnrollmentRequest(BaseModel):
    signer_name: str = Field(min_length=2, max_length=150)
    accepted_terms: bool = True
    signature_token: str | None = Field(default=None, max_length=200)
