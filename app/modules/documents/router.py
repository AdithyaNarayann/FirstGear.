from datetime import date

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.modules.documents.models import (
    DocumentOwnerType,
    DocumentType,
    VerificationStatus,
)
from app.modules.documents.schemas import (
    DocumentResponse,
    DocumentVerifyRequest,
    ESignEnrollmentRequest,
    EnrollmentTermsResponse,
    StudentKycStatusResponse,
)
from app.modules.documents.service import (
    get_authorized_document,
    get_enrollment_terms_summary,
    get_student_kyc_status,
    list_accessible_documents,
    record_enrollment_esign,
    upload_document,
    verify_document,
)
from app.modules.documents.storage import get_storage_backend
from app.modules.identity.models import User, UserRole

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.post(
    "/upload",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload(
    owner_type: DocumentOwnerType = Form(...),
    owner_id: int = Form(...),
    document_type: DocumentType = Form(...),
    expiry_date: date | None = Form(default=None),
    notes: str | None = Form(default=None),
    replace_existing: bool = Form(default=False),
    file: UploadFile = File(...),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return await upload_document(
        db,
        file=file,
        owner_type=owner_type,
        owner_id=owner_id,
        document_type=document_type,
        expiry_date=expiry_date,
        notes=notes,
        actor_user=current_user,
        replace_existing=replace_existing,
    )


@router.get("/students/{student_id}/kyc-status", response_model=StudentKycStatusResponse)
def read_student_kyc_status(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_student_kyc_status(
        db, student_id=student_id, actor_user=current_user
    )


@router.get(
    "/enrollments/{enrollment_id}/terms",
    response_model=EnrollmentTermsResponse,
)
def get_enrollment_terms(
    enrollment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_enrollment_terms_summary(
        db, enrollment_id=enrollment_id, actor_user=current_user
    )


@router.post(
    "/enrollments/{enrollment_id}/e-sign",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
def esign_enrollment(
    enrollment_id: int,
    data: ESignEnrollmentRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    return record_enrollment_esign(
        db, enrollment_id=enrollment_id, data=data, actor_user=current_user
    )


@router.get("/", response_model=list[DocumentResponse])
def list_documents(
    student_id: int | None = None,
    owner_type: DocumentOwnerType | None = None,
    verification_status: VerificationStatus | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return list_accessible_documents(
        db,
        actor_user=current_user,
        student_id=student_id,
        owner_type=owner_type,
        verification_status=verification_status,
    )


@router.get("/{doc_id}", response_model=DocumentResponse)
def get_document_metadata(
    doc_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_authorized_document(db, doc_id=doc_id, actor_user=current_user)


@router.get("/{doc_id}/download")
def download_document(
    doc_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    doc = get_authorized_document(db, doc_id=doc_id, actor_user=current_user)
    storage = get_storage_backend()
    content = storage.read(doc.storage_key)
    return Response(
        content=content,
        media_type=doc.content_type,
        headers={
            "Content-Disposition": f'attachment; filename="{doc.original_filename}"'
        },
    )


@router.patch("/{doc_id}/verify", response_model=DocumentResponse)
def verify_or_reject_document(
    doc_id: int,
    data: DocumentVerifyRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return verify_document(
        db, doc_id=doc_id, data=data, actor_user=current_user
    )
