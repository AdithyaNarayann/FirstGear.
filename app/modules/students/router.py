from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Guardian, Student, StudentGuardian
from app.modules.students.schemas import (
    AccountCandidateResponse,
    GuardianCreate,
    GuardianResponse,
    GuardianUpdate,
    StudentAccountLink,
    StudentCreate,
    StudentEligibilityResponse,
    StudentListResponse,
    StudentResponse,
    StudentSelfUpdate,
    StudentUpdate,
)
from app.modules.students.service import (
    assert_student_progress_access,
    compute_age_years,
    create_student_direct,
    get_visible_student,
    validate_student_dob,
    visible_students_query,
)

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)
SELF_EDITABLE_FIELDS = {
    "phone",
    "address",
    "pickup_address",
    "requires_pickup",
    "preferred_instructor_gender",
    "emergency_contact_name",
    "emergency_contact_phone",
}


@router.post("/", response_model=StudentResponse, status_code=status.HTTP_201_CREATED)
def create_student(
    data: StudentCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_student_direct(db, data, current_user)


@router.get("/", response_model=StudentListResponse)
def list_students(
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = visible_students_query(db, current_user)

    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(
                Student.full_name.ilike(search),
                Student.phone.ilike(search),
                Student.email.ilike(search),
            )
        )

    query = query.order_by(Student.created_at.desc(), Student.id.desc())
    total, students = paginate_query(db, query, page=page, page_size=page_size)

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": students,
    }


@router.get("/account-candidates", response_model=list[AccountCandidateResponse])
def list_student_account_candidates(
    q: str | None = Query(default=None, max_length=100),
    unlinked_only: bool = True,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    query = select(User).where(
        User.role == UserRole.STUDENT,
        User.is_active.is_(True),
    )
    if unlinked_only:
        linked_ids = select(Student.user_id).where(Student.user_id.is_not(None))
        query = query.where(User.id.notin_(linked_ids))
    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(User.full_name.ilike(search), User.email.ilike(search))
        )
    return db.scalars(query.order_by(User.full_name.asc()).limit(50)).all()


@router.patch("/me", response_model=StudentResponse)
def update_my_student_profile(
    data: StudentSelfUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.STUDENT)),
):
    student = db.scalar(
        select(Student).where(Student.user_id == current_user.id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Linked student profile not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    if "phone" in updates:
        if updates["phone"] is None:
            raise HTTPException(422, "Phone cannot be null")
        updates["phone"] = updates["phone"].strip()

    previous = {k: getattr(student, k) for k in updates}
    for field, value in updates.items():
        setattr(student, field, value)

    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_SELF_UPDATED",
        entity_type="student",
        entity_id=student.id,
        previous_values=previous,
        new_values=updates,
    )
    db.commit()
    db.refresh(student)
    return student


@router.get("/{student_id}", response_model=StudentResponse)
def get_student(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    return get_visible_student(db, student_id, current_user)


@router.get("/{student_id}/eligibility", response_model=StudentEligibilityResponse)
def get_student_eligibility(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = get_visible_student(db, student_id, current_user)
    if student.date_of_birth is None:
        return StudentEligibilityResponse(
            student_id=student.id,
            date_of_birth=None,
            age_years=None,
            eligible_two_wheeler=False,
            eligible_car=False,
            notes="Date of birth not recorded yet",
        )
    age = compute_age_years(student.date_of_birth)
    return StudentEligibilityResponse(
        student_id=student.id,
        date_of_birth=student.date_of_birth,
        age_years=age,
        eligible_two_wheeler=age >= settings.MIN_AGE_TWO_WHEELER,
        eligible_car=age >= settings.MIN_AGE_CAR,
    )


@router.patch("/{student_id}", response_model=StudentResponse)
def update_student(
    student_id: int,
    data: StudentUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT)
    ),
):
    student = db.scalar(
        select(Student).where(Student.id == student_id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Student not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    if current_user.role == UserRole.STUDENT:
        if student.user_id != current_user.id:
            raise HTTPException(403, "You can only update your own profile")
        disallowed = set(updates.keys()) - SELF_EDITABLE_FIELDS
        if disallowed:
            raise HTTPException(
                403,
                f"Students cannot modify restricted profile fields: {', '.join(sorted(disallowed))}",
            )

    if "date_of_birth" in updates:
        validate_student_dob(updates["date_of_birth"])

    if "full_name" in updates:
        if updates["full_name"] is None:
            raise HTTPException(422, "Name cannot be null")
        updates["full_name"] = updates["full_name"].strip()

    if "phone" in updates:
        if updates["phone"] is None:
            raise HTTPException(422, "Phone cannot be null")
        updates["phone"] = updates["phone"].strip()

    if "email" in updates and updates["email"] is not None:
        updates["email"] = str(updates["email"]).strip().lower()

    previous = {k: getattr(student, k) for k in updates}
    for field, value in updates.items():
        setattr(student, field, value)

    record_audit(
        db,
        actor_user=current_user,
        action=(
            "STUDENT_SELF_UPDATED"
            if current_user.role == UserRole.STUDENT
            else "STUDENT_UPDATED"
        ),
        entity_type="student",
        entity_id=student.id,
        previous_values=previous,
        new_values=updates,
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Student update conflicts with existing records")

    db.refresh(student)
    return student


@router.post("/{student_id}/account", response_model=StudentResponse)
def link_student_account(
    student_id: int,
    data: StudentAccountLink,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    student = db.scalar(
        select(Student).where(Student.id == student_id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Student not found")

    if student.user_id is not None:
        raise HTTPException(409, "Student already has a linked login account")

    user = db.get(User, data.user_id)
    if not user or not user.is_active or user.role != UserRole.STUDENT:
        raise HTTPException(400, "An active student-role user account is required")

    already_linked = db.scalar(
        select(Student.id).where(Student.user_id == user.id, Student.id != student.id)
    )
    if already_linked:
        raise HTTPException(409, "This login account is already linked to another student")

    if not student.email:
        raise HTTPException(
            400, "Student email is required before linking an account"
        )

    if student.email.lower() != user.email.lower():
        raise HTTPException(
            400, "Student and login account email addresses do not match"
        )

    student.user_id = user.id
    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_ACCOUNT_LINKED",
        entity_type="student",
        entity_id=student.id,
        new_values={"user_id": user.id, "user_email": user.email},
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "This account is already linked to another student"
        )

    db.refresh(student)
    return student


@router.delete("/{student_id}/account", response_model=StudentResponse)
def unlink_student_account(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    student = db.scalar(
        select(Student).where(Student.id == student_id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Student not found")
    if student.user_id is None:
        raise HTTPException(400, "Student has no linked login account")

    prev_uid = student.user_id
    student.user_id = None
    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_ACCOUNT_UNLINKED",
        entity_type="student",
        entity_id=student.id,
        previous_values={"user_id": prev_uid},
        new_values={"user_id": None},
    )
    db.commit()
    db.refresh(student)
    return student


@router.post(
    "/{student_id}/guardians",
    response_model=GuardianResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_guardian(
    student_id: int,
    data: GuardianCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    student = db.scalar(
        select(Student).where(Student.id == student_id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Student not found")

    guardian = None
    normalized_email = str(data.email).strip().lower() if data.email else None
    resolved_parent_user_id = data.parent_user_id

    if resolved_parent_user_id is None and normalized_email:
        matched_parent = db.scalar(
            select(User).where(
                func.lower(User.email) == normalized_email,
                User.role == UserRole.PARENT,
            )
        )
        if matched_parent:
            resolved_parent_user_id = matched_parent.id

    if resolved_parent_user_id is not None:
        parent_user = db.get(User, resolved_parent_user_id)
        if not parent_user or parent_user.role != UserRole.PARENT:
            raise HTTPException(400, "A valid parent account is required")

        if not normalized_email or normalized_email != parent_user.email.lower():
            raise HTTPException(
                400, "Guardian email must match the parent account email"
            )

        guardian = db.scalar(
            select(Guardian)
            .where(Guardian.user_id == parent_user.id)
            .with_for_update()
        )

    existing_links = db.scalars(
        select(StudentGuardian)
        .where(StudentGuardian.student_id == student_id)
        .with_for_update()
    ).all()

    if guardian:
        if any(link.guardian_id == guardian.id for link in existing_links):
            raise HTTPException(
                409, "This guardian is already linked to the student"
            )
    else:
        guardian = Guardian(
            user_id=resolved_parent_user_id,
            full_name=data.full_name.strip(),
            phone=data.phone.strip(),
            email=normalized_email,
        )
        db.add(guardian)
        db.flush()

    make_primary = data.is_primary or not existing_links
    if make_primary:
        for link in existing_links:
            link.is_primary = False

    association = StudentGuardian(
        student_id=student_id,
        guardian_id=guardian.id,
        relationship_type=data.relationship_type,
        is_primary=make_primary,
        can_view_progress=data.can_view_progress,
        can_receive_notifications=data.can_receive_notifications,
        can_view_payments=data.can_view_payments,
        can_view_bookings=data.can_view_bookings,
        can_view_documents=data.can_view_documents,
    )
    db.add(association)
    db.flush()

    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_GUARDIAN_ADDED",
        entity_type="student",
        entity_id=student.id,
        new_values={
            "guardian_id": guardian.id,
            "relationship_type": association.relationship_type.value,
            "is_primary": association.is_primary,
            "can_view_progress": association.can_view_progress,
            "can_receive_notifications": association.can_receive_notifications,
            "can_view_payments": association.can_view_payments,
            "can_view_bookings": association.can_view_bookings,
            "can_view_documents": association.can_view_documents,
        },
    )

    try:
        db.commit()
        db.refresh(guardian)
        db.refresh(association)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Guardian relationship could not be created")

    return _serialize_guardian_link(guardian, association)


def _serialize_guardian_link(guardian: Guardian, link: StudentGuardian) -> dict:
    return {
        "guardian_id": guardian.id,
        "user_id": guardian.user_id,
        "full_name": guardian.full_name,
        "phone": guardian.phone,
        "email": guardian.email,
        "relationship_type": link.relationship_type,
        "is_primary": link.is_primary,
        "can_view_progress": link.can_view_progress,
        "can_receive_notifications": link.can_receive_notifications,
        "can_view_payments": link.can_view_payments,
        "can_view_bookings": link.can_view_bookings,
        "can_view_documents": link.can_view_documents,
    }


@router.get("/{student_id}/guardians", response_model=list[GuardianResponse])
def list_guardians(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = get_visible_student(db, student_id, current_user)
    results = db.execute(
        select(Guardian, StudentGuardian)
        .join(StudentGuardian, StudentGuardian.guardian_id == Guardian.id)
        .where(StudentGuardian.student_id == student.id)
        .order_by(StudentGuardian.is_primary.desc(), StudentGuardian.id.asc())
    ).all()

    if current_user.role == UserRole.PARENT:
        results = [
            (g, l) for g, l in results if g.user_id == current_user.id
        ]

    return [_serialize_guardian_link(guardian, link) for guardian, link in results]


@router.patch("/{student_id}/guardians/{guardian_id}", response_model=GuardianResponse)
def update_guardian_link(
    student_id: int,
    guardian_id: int,
    data: GuardianUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    link = db.scalar(
        select(StudentGuardian)
        .where(
            StudentGuardian.student_id == student_id,
            StudentGuardian.guardian_id == guardian_id,
        )
        .with_for_update()
    )
    if not link:
        raise HTTPException(404, "Guardian relationship not found")

    guardian = db.get(Guardian, guardian_id)
    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    if updates.get("is_primary") is True:
        others = db.scalars(
            select(StudentGuardian)
            .where(
                StudentGuardian.student_id == student_id,
                StudentGuardian.guardian_id != guardian_id,
            )
            .with_for_update()
        ).all()
        for other in others:
            other.is_primary = False

    for k, v in updates.items():
        setattr(link, k, v)

    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_GUARDIAN_UPDATED",
        entity_type="student",
        entity_id=student_id,
        new_values={"guardian_id": guardian_id, **updates},
    )
    db.commit()
    db.refresh(link)
    return _serialize_guardian_link(guardian, link)


@router.delete("/{student_id}/guardians/{guardian_id}")
def remove_guardian(
    student_id: int,
    guardian_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    student = db.scalar(
        select(Student).where(Student.id == student_id).with_for_update()
    )
    if not student:
        raise HTTPException(404, "Student not found")

    link = db.scalar(
        select(StudentGuardian)
        .where(
            StudentGuardian.student_id == student_id,
            StudentGuardian.guardian_id == guardian_id,
        )
        .with_for_update()
    )
    if not link:
        raise HTTPException(404, "Guardian relationship not found")

    was_primary = link.is_primary
    guardian = db.get(Guardian, guardian_id)
    db.delete(link)
    db.flush()

    if was_primary:
        next_link = db.scalar(
            select(StudentGuardian)
            .where(StudentGuardian.student_id == student_id)
            .order_by(StudentGuardian.id.asc())
            .limit(1)
        )
        if next_link:
            next_link.is_primary = True

    remaining_links = db.scalar(
        select(func.count(StudentGuardian.id)).where(
            StudentGuardian.guardian_id == guardian_id
        )
    )
    if remaining_links == 0 and guardian:
        db.delete(guardian)

    record_audit(
        db,
        actor_user=current_user,
        action="STUDENT_GUARDIAN_REMOVED",
        entity_type="student",
        entity_id=student_id,
        previous_values={"guardian_id": guardian_id},
    )
    db.commit()
    return {"message": "Guardian relationship removed"}


@router.get("/{student_id}/history")
def get_student_history(
    student_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    student = get_visible_student(db, student_id, current_user)

    perm_progress = True
    perm_bookings = True
    perm_payments = current_user.role in (*STAFF_ROLES, UserRole.STUDENT)
    perm_documents = current_user.role in (*STAFF_ROLES, UserRole.STUDENT)
    perm_notifications = True

    if current_user.role == UserRole.PARENT:
        link = db.scalar(
            select(StudentGuardian)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                StudentGuardian.student_id == student.id,
                Guardian.user_id == current_user.id,
            )
            .limit(1)
        )
        if not link:
            raise HTTPException(404, "Student not found")
        perm_progress = link.can_view_progress
        perm_bookings = link.can_view_bookings
        perm_payments = link.can_view_payments
        perm_documents = link.can_view_documents
        perm_notifications = link.can_receive_notifications

    from app.modules.admissions.models import Lead
    from app.modules.courses.models import Enrollment
    from app.modules.documents.models import Document, DocumentOwnerType
    from app.modules.finance.models import Invoice, Payment
    from app.modules.lessons.models import LessonEvaluation
    from app.modules.licensing.models import LicenceCase
    from app.modules.scheduling.models import LessonBooking

    lead = (
        db.get(Lead, student.lead_id)
        if (student.lead_id and current_user.role != UserRole.PARENT)
        else None
    )
    enrollments = (
        db.scalars(
            select(Enrollment)
            .where(Enrollment.student_id == student.id)
            .order_by(Enrollment.created_at.desc())
        ).all()
        if (perm_progress or perm_payments)
        else []
    )
    bookings = (
        db.scalars(
            select(LessonBooking)
            .where(LessonBooking.student_id == student.id)
            .order_by(LessonBooking.start_time.desc())
        ).all()
        if perm_bookings
        else []
    )
    evaluations = (
        db.scalars(
            select(LessonEvaluation)
            .where(LessonEvaluation.student_id == student.id)
            .order_by(LessonEvaluation.recorded_at.desc())
        ).all()
        if perm_progress
        else []
    )
    licence_cases = (
        db.scalars(
            select(LicenceCase)
            .where(LicenceCase.student_id == student.id)
            .order_by(LicenceCase.created_at.desc())
        ).all()
        if perm_progress
        else []
    )
    documents = (
        db.scalars(
            select(Document)
            .where(
                or_(
                    Document.student_id == student.id,
                    (
                        (Document.owner_type == DocumentOwnerType.STUDENT)
                        & (Document.owner_id == student.id)
                    ),
                )
            )
            .order_by(Document.created_at.desc())
        ).all()
        if perm_documents
        else []
    )

    invoices_data = []
    payments_data = []
    if perm_payments:
        invoices = db.scalars(
            select(Invoice)
            .where(Invoice.student_id == student.id)
            .order_by(Invoice.created_at.desc())
        ).all()
        payments = db.scalars(
            select(Payment)
            .where(Payment.student_id == student.id)
            .order_by(Payment.paid_at.desc())
        ).all()
        invoices_data = [
            {
                "id": inv.id,
                "invoice_number": inv.invoice_number,
                "total_amount": str(inv.total_amount),
                "paid_amount": str(inv.paid_amount),
                "refunded_amount": str(inv.refunded_amount),
                "status": inv.status.value,
                "issued_at": inv.issued_at,
            }
            for inv in invoices
        ]
        payments_data = [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "invoice_id": p.invoice_id,
                "amount": str(p.amount),
                "payment_method": p.payment_method.value,
                "status": p.status.value,
                "paid_at": p.paid_at,
            }
            for p in payments
        ]

    return {
        "student": StudentResponse.model_validate(student),
        "permissions": {
            "can_view_progress": perm_progress,
            "can_view_bookings": perm_bookings,
            "can_view_payments": perm_payments,
            "can_view_documents": perm_documents,
            "can_receive_notifications": perm_notifications,
        },
        "source_enquiry": (
            {
                "id": lead.id,
                "source": lead.source.value,
                "vehicle_interest": lead.vehicle_interest.value,
                "status": lead.status.value,
                "created_at": lead.created_at,
                "converted_at": lead.converted_at,
            }
            if lead
            else None
        ),
        "enrollments": [
            {
                "id": e.id,
                "enrollment_number": e.enrollment_number,
                "course_name": e.course_name_snapshot,
                "total_price": str(e.total_price),
                "status": e.status.value,
                "created_at": e.created_at,
                "activated_at": e.activated_at,
            }
            for e in enrollments
        ],
        "lessons": [
            {
                "id": b.id,
                "booking_number": b.booking_number,
                "session_type": b.session_type.value,
                "start_time": b.start_time,
                "end_time": b.end_time,
                "status": b.status.value,
                "instructor_id": b.instructor_id,
                "vehicle_id": b.vehicle_id,
            }
            for b in bookings
        ],
        "progress_evaluations": [
            {
                "id": ev.id,
                "booking_id": ev.booking_id,
                "overall_rating": ev.overall_rating,
                "summary_notes": ev.summary_notes,
                "weak_areas": ev.weak_areas,
                "recommended_next_practice": ev.recommended_next_practice,
                "recorded_at": ev.recorded_at,
            }
            for ev in evaluations
        ],
        "invoices": invoices_data,
        "payments": payments_data,
        "licence_cases": [
            {
                "id": lc.id,
                "rto_office": lc.rto_office,
                "vehicle_class": lc.vehicle_class,
                "stage": lc.stage.value,
                "ll_number": lc.ll_number,
                "dl_eligibility_date": lc.dl_eligibility_date,
                "ll_expiry_date": lc.ll_expiry_date,
                "dl_number": lc.dl_number,
            }
            for lc in licence_cases
        ],
        "documents": [
            {
                "id": d.id,
                "document_type": d.document_type.value,
                "original_filename": d.original_filename,
                "verification_status": d.verification_status.value,
                "expiry_date": d.expiry_date,
                "created_at": d.created_at,
            }
            for d in documents
        ],
    }
