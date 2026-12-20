import base64
import binascii
from datetime import date
import json
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import business_today, utc_now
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
from app.modules.students.models import Guardian, Student, StudentGuardian
from app.modules.students.service import (
    assert_student_guardian_permission,
    get_visible_student,
)

CURRENT_TERMS_VERSION = "FG-ENR-TERMS-v2026.1"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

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
            if actor_user.role == UserRole.PARENT:
                assert_student_guardian_permission(
                    db, student.id, actor_user, "can_view_documents"
                )
            else:
                get_visible_student(db, student.id, actor_user)
        return student.id

    if owner_type == DocumentOwnerType.ENROLLMENT:
        enrollment = db.get(Enrollment, owner_id)
        if not enrollment:
            raise HTTPException(404, "Enrolment not found")
        if actor_user.role not in STAFF_ROLES:
            if actor_user.role == UserRole.PARENT:
                assert_student_guardian_permission(
                    db, enrollment.student_id, actor_user, "can_view_documents"
                )
            else:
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
    replace_existing: bool = False,
) -> Document:
    student_id = _validate_owner_and_access(
        db, owner_type=owner_type, owner_id=owner_id, actor_user=actor_user
    )

    reusable_kyc_types = {
        DocumentType.IDENTITY_PROOF,
        DocumentType.ADDRESS_PROOF,
        DocumentType.PHOTOGRAPH,
        DocumentType.LEARNERS_LICENCE,
        DocumentType.DRIVING_LICENCE,
    }
    if (
        owner_type == DocumentOwnerType.STUDENT
        and student_id is not None
        and document_type in reusable_kyc_types
        and not replace_existing
    ):
        today = business_today()
        existing_valid = db.scalar(
            select(Document)
            .where(
                Document.student_id == student_id,
                Document.document_type == document_type,
                Document.verification_status == VerificationStatus.VERIFIED,
                or_(Document.expiry_date.is_(None), Document.expiry_date >= today),
            )
            .order_by(Document.created_at.desc())
            .limit(1)
        )
        if existing_valid is not None:
            raise HTTPException(
                409,
                (
                    f"Valid verified {document_type.value.replace('_', ' ')} "
                    f"(Document #{existing_valid.id}) is already available; reuse it instead of collecting again, "
                    "or pass replace_existing=true to supersede."
                ),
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


def _decode_png_signature(data_url: str) -> bytes:
    prefix = "data:image/png;base64,"
    raw = data_url.strip()
    if not raw.startswith(prefix):
        raise HTTPException(
            422, "Signature must be a PNG canvas image data URL (data:image/png;base64,...)"
        )
    b64_part = raw[len(prefix) :]
    try:
        img_bytes = base64.b64decode(b64_part, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "Invalid base64 signature payload")
    if not img_bytes.startswith(PNG_MAGIC) or len(img_bytes) < 100:
        raise HTTPException(
            422, "Signature image is invalid or blank; please draw a clear signature"
        )
    if len(img_bytes) > 512 * 1024:
        raise HTTPException(413, "Signature image exceeds 512 KB limit")
    return img_bytes


def get_enrollment_terms_summary(
    db: Session, *, enrollment_id: int, actor_user: User
) -> dict:
    enrollment = db.get(Enrollment, enrollment_id)
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")

    if actor_user.role not in STAFF_ROLES:
        if actor_user.role == UserRole.PARENT:
            assert_student_guardian_permission(
                db, enrollment.student_id, actor_user, "can_view_documents"
            )
        else:
            get_visible_student(db, enrollment.student_id, actor_user)

    student = db.get(Student, enrollment.student_id)
    existing = db.scalar(
        select(Document)
        .where(
            Document.owner_type == DocumentOwnerType.ENROLLMENT,
            Document.owner_id == enrollment.id,
            Document.document_type == DocumentType.SIGNED_ENROLMENT_FORM,
        )
        .order_by(Document.created_at.desc())
        .limit(1)
    )
    from app.modules.settings.service import get_school_settings

    cutoff_hours = get_school_settings(db).cancellation_cutoff_hours
    terms_text = (
        f"FirstGear Driving School (Pune) — Enrolment Agreement ({CURRENT_TERMS_VERSION})\n"
        f"Learner: {student.full_name if student else enrollment.student_id} | "
        f"Course: {enrollment.course_name_snapshot} ({enrollment.enrollment_number})\n"
        f"Package Fee: INR {enrollment.total_price} "
        f"(Included Govt/RTO allocation: INR {enrollment.included_govt_fee_snapshot}).\n"
        f"1. Operating hours are 06:00–20:00 IST. Lessons cancelled less than {cutoff_hours} hours "
        "before start time consume 1 lesson credit.\n"
        "2. Learner's Licence (LL) holders must wait 30 days from LL issue before RTO driving tests; LL is valid for 6 months.\n"
        "3. This electronic signature captures your acknowledgement and consent in FirstGear records "
        "(it is an electronic acceptance signature, not a legally certified DSC token)."
    )
    return {
        "enrollment_id": enrollment.id,
        "enrollment_number": enrollment.enrollment_number,
        "student_id": enrollment.student_id,
        "student_name": student.full_name if student else "Learner",
        "course_name": enrollment.course_name_snapshot,
        "total_price": str(enrollment.total_price),
        "included_govt_fee": str(enrollment.included_govt_fee_snapshot),
        "terms_version": CURRENT_TERMS_VERSION,
        "terms_text": terms_text,
        "already_signed": existing is not None,
        "signed_document_id": existing.id if existing else None,
        "signed_at": existing.signed_at if existing else None,
        "signer_name": existing.signer_name if existing else None,
    }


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
    elif actor_user.role in STAFF_ROLES:
        if data.signature_channel != "in_person_kiosk":
            raise HTTPException(
                403,
                "Staff cannot silently sign on a student's behalf; capture the learner's canvas signature via in_person_kiosk or instruct the learner to sign in the Student Portal",
            )
    else:
        raise HTTPException(403, "Insufficient permissions")

    sig_bytes = _decode_png_signature(data.signature_data_url)
    sig_sha = compute_sha256(sig_bytes)
    signed_at = utc_now()
    signer = data.signer_name.strip()

    storage = get_storage_backend()
    storage_key = storage.save(extension=".png", data=sig_bytes)

    doc = Document(
        owner_type=DocumentOwnerType.ENROLLMENT,
        owner_id=enrollment.id,
        student_id=enrollment.student_id,
        document_type=DocumentType.SIGNED_ENROLMENT_FORM,
        original_filename=f"{enrollment.enrollment_number}_signed.png",
        content_type="image/png",
        file_size_bytes=len(sig_bytes),
        storage_key=storage_key,
        checksum_sha256=sig_sha,
        upload_status=UploadStatus.UPLOADED,
        verification_status=VerificationStatus.VERIFIED,
        verified_by_id=actor_user.id,
        verified_at=signed_at,
        signer_name=signer,
        terms_version=data.terms_version.strip(),
        signed_at=signed_at,
        signature_channel=data.signature_channel,
        uploaded_by_id=actor_user.id,
        notes=(
            f"Electronic canvas signature captured by {signer} via {data.signature_channel} "
            f"(terms {data.terms_version.strip()}, SHA-256 {sig_sha[:16]}...; uncertified electronic acknowledgement)"
        ),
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
            new_values={
                "document_id": doc.id,
                "signer_name": signer,
                "terms_version": doc.terms_version,
                "signature_channel": doc.signature_channel,
                "checksum_sha256": sig_sha,
            },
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
        if actor_user.role == UserRole.STUDENT:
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
        elif actor_user.role == UserRole.PARENT:
            if student_id is not None:
                student = assert_student_guardian_permission(
                    db, student_id, actor_user, "can_view_documents"
                )
                query = query.where(Document.student_id == student.id)
            else:
                permitted_ids = db.scalars(
                    select(StudentGuardian.student_id)
                    .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
                    .where(
                        Guardian.user_id == actor_user.id,
                        StudentGuardian.can_view_documents.is_(True),
                    )
                ).all()
                if not permitted_ids:
                    return []
                query = query.where(Document.student_id.in_(permitted_ids))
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


def get_student_kyc_status(
    db: Session, *, student_id: int, actor_user: User
) -> dict:
    student_id_checked = _validate_owner_and_access(
        db,
        owner_type=DocumentOwnerType.STUDENT,
        owner_id=student_id,
        actor_user=actor_user,
    )
    assert student_id_checked is not None
    student = db.get(Student, student_id_checked)
    docs = list(
        db.scalars(
            select(Document)
            .where(
                or_(
                    Document.student_id == student_id_checked,
                    (
                        (Document.owner_type == DocumentOwnerType.STUDENT)
                        & (Document.owner_id == student_id_checked)
                    ),
                )
            )
            .order_by(Document.created_at.desc(), Document.id.desc())
        ).all()
    )
    today = business_today()
    kyc_specs = [
        (DocumentType.IDENTITY_PROOF, "Identity Proof"),
        (DocumentType.ADDRESS_PROOF, "Address Proof"),
        (DocumentType.PHOTOGRAPH, "Learner Photograph"),
        (DocumentType.LEARNERS_LICENCE, "Learner's Licence"),
        (DocumentType.DRIVING_LICENCE, "Driving Licence"),
    ]
    slots: list[dict] = []
    ready_core = True
    for dtype, label in kyc_specs:
        matching = [d for d in docs if d.document_type == dtype]
        valid = next(
            (
                d
                for d in matching
                if d.verification_status == VerificationStatus.VERIFIED
                and (d.expiry_date is None or d.expiry_date >= today)
            ),
            None,
        )
        pending = next(
            (
                d
                for d in matching
                if d.verification_status == VerificationStatus.PENDING
            ),
            None,
        )
        expired = next(
            (
                d
                for d in matching
                if d.verification_status == VerificationStatus.VERIFIED
                and d.expiry_date is not None
                and d.expiry_date < today
            ),
            None,
        )
        rejected = next(
            (
                d
                for d in matching
                if d.verification_status == VerificationStatus.REJECTED
            ),
            None,
        )

        if valid is not None:
            status_val, doc_ref, needs = "valid", valid, False
        elif pending is not None:
            status_val, doc_ref, needs = "pending", pending, False
        elif expired is not None:
            status_val, doc_ref, needs = "expired", expired, True
        elif rejected is not None:
            status_val, doc_ref, needs = "rejected", rejected, True
        else:
            status_val, doc_ref, needs = "missing", None, True

        if dtype in (
            DocumentType.IDENTITY_PROOF,
            DocumentType.ADDRESS_PROOF,
            DocumentType.PHOTOGRAPH,
        ) and status_val != "valid":
            ready_core = False

        slots.append(
            {
                "document_type": dtype,
                "label": label,
                "status": status_val,
                "needs_collection": needs,
                "document_id": doc_ref.id if doc_ref else None,
                "original_filename": doc_ref.original_filename if doc_ref else None,
                "expiry_date": doc_ref.expiry_date if doc_ref else None,
                "rejection_reason": doc_ref.rejection_reason if doc_ref else None,
            }
        )

    return {
        "student_id": student_id_checked,
        "student_name": student.full_name if student else f"Student #{student_id_checked}",
        "ready_for_enrolment_kyc": ready_core,
        "slots": slots,
    }
