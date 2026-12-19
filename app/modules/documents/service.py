from datetime import date
import json
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.courses.models import Enrollment
from app.modules.documents.models import (
    Document,
    DocumentOwnerType,
    DocumentType,
    UploadStatus,
    VerificationStatus,
)
from app.modules.documents.schemas import DocumentVerifyRequest, ESignEnrollmentRequest
from app.modules.documents.storage import compute_sha256, get_storage_backend
from app.modules.fleet.models import Vehicle
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import Instructor
from app.modules.licensing.models import LicenceCase
from app.modules.students.models import Student
from app.modules.students.service import get_visible_student

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/json",
}
STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


def _validate_owner_and_access(
    db: Session,
    *,
    owner_type: DocumentOwnerType,
    owner_id: int,
    actor_user: User,
) -> int | None:
    if owner_type == DocumentOwnerType.STUDENT:
        student = db.get(Student, owner_id)
        if not student:
            raise HTTPException(404, "Student not found")
        if actor_user.role not in STAFF_ROLES:
            get_visible_student(db, student.id, actor_user)
        return student.id

    if owner_type == DocumentOwnerType.ENROLLMENT:
        enrollment = db.get(Enrollment, owner_id)
        if not enrollment:
            raise HTTPException(404, "Enrolment not found")
        if actor_user.role not in STAFF_ROLES:
            get_visible_student(db, enrollment.student_id, actor_user)
        return enrollment.student_id

    if owner_type == DocumentOwnerType.VEHICLE:
        if actor_user.role not in STAFF_ROLES:
            raise HTTPException(403, "Only staff can manage vehicle documents")
        if not db.get(Vehicle, owner_id):
            raise HTTPException(404, "Vehicle not found")
        return None

    if owner_type == DocumentOwnerType.INSTRUCTOR:
        inst = db.get(Instructor, owner_id)
        if not inst:
            raise HTTPException(404, "Instructor not found")
        if actor_user.role not in STAFF_ROLES and inst.user_id != actor_user.id:
            raise HTTPException(403, "Not authorised to access instructor documents")
        return None

    raise HTTPException(400, "Unsupported document owner_type")


async def upload_document(
    db: Session,
    *,
    file: UploadFile,
    owner_type: DocumentOwnerType,
    owner_id: int,
    document_type: DocumentType,
    expiry_date: date | None,
    notes: str | None,
    actor_user: User,
) -> Document:
    student_id = _validate_owner_and_access(
        db, owner_type=owner_type, owner_id=owner_id, actor_user=actor_user
    )

    orig_name = Path(file.filename or "upload.bin").name
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            422,
            f"Unsupported file extension '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    content_type = (file.content_type or "application/octet-stream").lower()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            422, f"Unsupported MIME type '{content_type}'"
        )

    content = await file.read()
    if not content:
        raise HTTPException(422, "Uploaded file is empty")
    if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            413,
            f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_BYTES} bytes",
        )

    storage = get_storage_backend()
    storage_key = storage.save(extension=ext, data=content)

    doc = Document(
        owner_type=owner_type,
        owner_id=owner_id,
        student_id=student_id,
        document_type=document_type,
        original_filename=orig_name,
        content_type=content_type,
        file_size_bytes=len(content),
        storage_key=storage_key,
        checksum_sha256=compute_sha256(content),
        upload_status=UploadStatus.UPLOADED,
        verification_status=VerificationStatus.PENDING,
        expiry_date=expiry_date,
        notes=notes,
        uploaded_by_id=actor_user.id,
    )

    try:
        db.add(doc)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="DOCUMENT_UPLOADED",
            entity_type="document",
            entity_id=doc.id,
            new_values={
                "owner_type": owner_type.value,
                "owner_id": owner_id,
                "document_type": document_type.value,
                "file_size_bytes": len(content),
            },
        )
        db.commit()
        db.refresh(doc)
        return doc
    except Exception:
        db.rollback()
        storage.delete(storage_key)
        raise


def verify_document(
    db: Session,
    *,
    doc_id: int,
    data: DocumentVerifyRequest,
    actor_user: User,
) -> Document:
    doc = db.scalar(
        select(Document).where(Document.id == doc_id).with_for_update()
    )
    if not doc:
        raise HTTPException(404, "Document not found")

    if data.status == VerificationStatus.REJECTED and not (
        data.rejection_reason and data.rejection_reason.strip()
    ):
        raise HTTPException(
            422, "rejection_reason is required when rejecting a document"
        )

    prev = doc.verification_status
    doc.verification_status = data.status
    doc.verified_by_id = actor_user.id
    doc.verified_at = utc_now()
    doc.rejection_reason = (
        data.rejection_reason.strip()
        if data.status == VerificationStatus.REJECTED and data.rejection_reason
        else None
    )

    if (
        data.status == VerificationStatus.VERIFIED
        and doc.student_id is not None
    ):
        cases = db.scalars(
            select(LicenceCase)
            .where(
                LicenceCase.student_id == doc.student_id,
                LicenceCase.documents_submitted.is_(False),
            )
            .with_for_update()
        ).all()
        for c in cases:
            c.documents_submitted = True

    record_audit(
        db,
        actor_user=actor_user,
        action="DOCUMENT_VERIFICATION_UPDATED",
        entity_type="document",
        entity_id=doc.id,
        previous_values={"verification_status": prev.value},
        new_values={
            "verification_status": doc.verification_status.value,
            "rejection_reason": doc.rejection_reason,
        },
    )
    db.commit()
    db.refresh(doc)
    return doc


def record_enrollment_esign(
    db: Session,
    *,
    enrollment_id: int,
    data: ESignEnrollmentRequest,
    actor_user: User,
) -> Document:
    if not data.accepted_terms:
        raise HTTPException(422, "Terms must be accepted to sign enrolment form")

    enrollment = db.get(Enrollment, enrollment_id)
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")

    if actor_user.role == UserRole.STUDENT:
        student = db.get(Student, enrollment.student_id)
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only sign your own enrolment form")
    elif actor_user.role not in STAFF_ROLES:
        raise HTTPException(403, "Insufficient permissions")

    payload = json.dumps(
        {
            "enrollment_id": enrollment.id,
            "enrollment_number": enrollment.enrollment_number,
            "student_id": enrollment.student_id,
            "signer_name": data.signer_name.strip(),
            "accepted_terms": True,
            "signed_at": utc_now().isoformat(),
            "signature_token": data.signature_token,
        },
        indent=2,
    ).encode("utf-8")

    storage = get_storage_backend()
    storage_key = storage.save(extension=".json", data=payload)

    doc = Document(
        owner_type=DocumentOwnerType.ENROLLMENT,
        owner_id=enrollment.id,
        student_id=enrollment.student_id,
        document_type=DocumentType.SIGNED_ENROLMENT_FORM,
        original_filename=f"{enrollment.enrollment_number}_signed.json",
        content_type="application/json",
        file_size_bytes=len(payload),
        storage_key=storage_key,
        checksum_sha256=compute_sha256(payload),
        upload_status=UploadStatus.UPLOADED,
        verification_status=VerificationStatus.VERIFIED,
        verified_by_id=actor_user.id,
        verified_at=utc_now(),
        uploaded_by_id=actor_user.id,
        notes=f"E-signed by {data.signer_name.strip()}",
    )
    try:
        db.add(doc)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="ENROLMENT_FORM_ESIGNED",
            entity_type="enrollment",
            entity_id=enrollment.id,
            new_values={"document_id": doc.id, "signer_name": data.signer_name},
        )
        db.commit()
        db.refresh(doc)
        return doc
    except Exception:
        db.rollback()
        storage.delete(storage_key)
        raise


def get_authorized_document(
    db: Session, *, doc_id: int, actor_user: User
) -> Document:
    doc = db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    _validate_owner_and_access(
        db,
        owner_type=doc.owner_type,
        owner_id=doc.owner_id,
        actor_user=actor_user,
    )
    return doc


def list_accessible_documents(
    db: Session,
    *,
    actor_user: User,
    student_id: int | None = None,
    owner_type: DocumentOwnerType | None = None,
    verification_status: VerificationStatus | None = None,
) -> list[Document]:
    query = select(Document)
    if actor_user.role not in STAFF_ROLES:
        if actor_user.role in (UserRole.STUDENT, UserRole.PARENT):
            if student_id is not None:
                student = get_visible_student(db, student_id, actor_user)
                query = query.where(Document.student_id == student.id)
            else:
                from app.modules.students.service import visible_students_query

                visible_ids = db.scalars(
                    select(visible_students_query(db, actor_user).subquery().c.id)
                ).all()
                if not visible_ids:
                    return []
                query = query.where(Document.student_id.in_(visible_ids))
        elif actor_user.role == UserRole.INSTRUCTOR:
            inst = db.scalar(
                select(Instructor).where(Instructor.user_id == actor_user.id)
            )
            if not inst:
                return []
            query = query.where(
                Document.owner_type == DocumentOwnerType.INSTRUCTOR,
                Document.owner_id == inst.id,
            )
        else:
            raise HTTPException(403, "Insufficient permissions")
    else:
        if student_id is not None:
            query = query.where(
                or_(
                    Document.student_id == student_id,
                    (
                        (Document.owner_type == DocumentOwnerType.STUDENT)
                        & (Document.owner_id == student_id)
                    ),
                )
            )

    if owner_type is not None:
        query = query.where(Document.owner_type == owner_type)
    if verification_status is not None:
        query = query.where(Document.verification_status == verification_status)
    return list(db.scalars(query.order_by(Document.created_at.desc())).all())
