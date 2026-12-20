from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.courses.models import (
    Course,
    CourseComponent,
    CourseComponentType,
    CourseOffer,
    CourseOfferStatus,
    CoursePricingModel,
    CreditEntryReason,
    CreditLedgerEntry,
    Enrollment,
    EnrollmentComponent,
    EnrollmentStatus,
    ExtraLessonPurchase,
    ExtraLessonPurchaseStatus,
)
from app.modules.courses.schemas import (
    CourseOfferCreate,
    CourseOfferFollowUpRequest,
    CourseOfferRespondRequest,
    CreditAdjustmentRequest,
    EnrollmentCreate,
    ExtraLessonPurchaseCreate,
)
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Guardian, Student, StudentGuardian
from app.modules.students.service import validate_course_age_eligibility


def create_enrollment(
    db: Session,
    data: EnrollmentCreate,
    created_by_id: int,
    *,
    commit: bool = True,
) -> Enrollment:
    course = db.scalar(
        select(Course)
        .where(Course.id == data.course_id, Course.is_active.is_(True))
        .with_for_update()
    )
    if not course:
        raise HTTPException(404, "Active course not found")

    student = db.get(Student, data.student_id)
    if not student:
        raise HTTPException(404, "Student not found")

    if (
        course.pricing_model == CoursePricingModel.FIXED_PACKAGE
        and data.quantity != 1
    ):
        raise HTTPException(422, "Fixed-package courses must have quantity 1")

    components = db.scalars(
        select(CourseComponent)
        .where(CourseComponent.course_id == course.id)
        .order_by(CourseComponent.id)
    ).all()

    if not components:
        raise HTTPException(400, "Course has no configured components")

    if course.pricing_model == CoursePricingModel.PER_LESSON:
        if any(
            c.component_type != CourseComponentType.DRIVING_LESSON
            for c in components
        ):
            raise HTTPException(
                400,
                "Per-lesson courses can only contain driving lesson credits",
            )

    validate_course_age_eligibility(
        student, {c.vehicle_type for c in components}
    )

    total_price = (course.price * Decimal(data.quantity)).quantize(
        Decimal("0.01")
    )

    enrollment = Enrollment(
        enrollment_number=f"FG-ENR-{uuid4().hex[:12].upper()}",
        student_id=student.id,
        course_id=course.id,
        course_code_snapshot=course.code,
        course_name_snapshot=course.name,
        unit_price_snapshot=course.price,
        included_govt_fee_snapshot=course.included_govt_fee_amount,
        quantity=data.quantity,
        total_price=total_price,
        status=EnrollmentStatus.PENDING_PAYMENT,
        created_by_id=created_by_id,
    )

    try:
        db.add(enrollment)
        db.flush()

        for component in components:
            db.add(
                EnrollmentComponent(
                    enrollment_id=enrollment.id,
                    source_component_id=component.id,
                    component_type=component.component_type.value,
                    label=component.label,
                    quantity=component.quantity * data.quantity,
                    duration_minutes=component.duration_minutes,
                    vehicle_type=component.vehicle_type,
                )
            )

        record_audit(
            db,
            actor_user_id=created_by_id,
            action="ENROLLMENT_CREATED",
            entity_type="enrollment",
            entity_id=enrollment.id,
            new_values={
                "enrollment_number": enrollment.enrollment_number,
                "student_id": enrollment.student_id,
                "course_code": enrollment.course_code_snapshot,
                "total_price": enrollment.total_price,
            },
        )
        if commit:
            db.commit()
            db.refresh(enrollment)
        else:
            db.flush()
        return enrollment
    except Exception:
        db.rollback()
        raise


def _check_payment_threshold_met(db: Session, enrollment: Enrollment) -> bool:
    from app.modules.finance.models import Invoice, InvoiceStatus

    invoices = db.scalars(
        select(Invoice).where(
            Invoice.enrollment_id == enrollment.id,
            Invoice.extra_lesson_purchase_id.is_(None),
            Invoice.status != InvoiceStatus.VOID,
        )
    ).all()
    if not invoices:
        return False

    total_billed = sum((inv.total_amount for inv in invoices), Decimal("0.00"))
    net_paid = sum(
        (inv.paid_amount - inv.refunded_amount for inv in invoices),
        Decimal("0.00"),
    )
    if total_billed <= Decimal("0.00"):
        return False

    cfg_min_pct = settings.MIN_ACTIVATION_PAYMENT_PERCENT
    try:
        from app.modules.settings.service import get_school_settings

        cfg_min_pct = get_school_settings(db).min_activation_payment_percent
    except Exception:
        pass

    required_ratio = cfg_min_pct / Decimal("100.00")
    required_amount = (total_billed * required_ratio).quantize(Decimal("0.01"))
    return net_paid >= required_amount


def activate_enrollment(
    db: Session,
    enrollment_id: int,
    activated_by_id: int,
    *,
    verified_by_payment: bool = False,
    override_payment_check: bool = False,
    override_reason: str | None = None,
    commit: bool = True,
) -> Enrollment:
    enrollment = db.scalar(
        select(Enrollment)
        .where(Enrollment.id == enrollment_id)
        .with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")

    if enrollment.status != EnrollmentStatus.PENDING_PAYMENT:
        raise HTTPException(
            409,
            f"Cannot activate an enrolment in {enrollment.status.value} state",
        )

    if not verified_by_payment:
        if override_payment_check:
            if not override_reason or not override_reason.strip():
                raise HTTPException(
                    422,
                    "override_reason is required when overriding payment check",
                )
            enrollment.payment_override_reason = override_reason.strip()
        elif not _check_payment_threshold_met(db, enrollment):
            from app.modules.settings.service import get_school_settings

            cfg_min_pct = get_school_settings(db).min_activation_payment_percent
            raise HTTPException(
                409,
                (
                    f"Minimum {cfg_min_pct}% invoice payment "
                    "is required before activation"
                ),
            )

    components = db.scalars(
        select(EnrollmentComponent)
        .where(EnrollmentComponent.enrollment_id == enrollment.id)
        .with_for_update()
    ).all()
    if not components:
        raise HTTPException(409, "Enrolment has no component snapshots")

    for component in components:
        idem_key = f"enrollment:{enrollment.id}:component:{component.id}:grant"
        existing_grant = db.scalar(
            select(CreditLedgerEntry).where(
                CreditLedgerEntry.idempotency_key == idem_key
            )
        )
        if not existing_grant:
            db.add(
                CreditLedgerEntry(
                    enrollment_id=enrollment.id,
                    enrollment_component_id=component.id,
                    delta=component.quantity,
                    reason=CreditEntryReason.ENROLLMENT_GRANT,
                    notes="Initial course credits",
                    idempotency_key=idem_key,
                    created_by_id=activated_by_id,
                )
            )

    enrollment.status = EnrollmentStatus.ACTIVE
    enrollment.activated_at = utc_now()
    enrollment.activated_by_id = activated_by_id

    record_audit(
        db,
        actor_user_id=activated_by_id,
        action="ENROLLMENT_ACTIVATED",
        entity_type="enrollment",
        entity_id=enrollment.id,
        new_values={
            "status": enrollment.status.value,
            "verified_by_payment": verified_by_payment,
            "payment_override_reason": enrollment.payment_override_reason,
        },
    )

    if commit:
        try:
            db.commit()
            db.refresh(enrollment)
        except Exception:
            db.rollback()
            raise
    else:
        db.flush()

    return enrollment


def complete_enrollment(
    db: Session, enrollment_id: int, actor_user_id: int
) -> Enrollment:
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.id == enrollment_id).with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")
    if enrollment.status != EnrollmentStatus.ACTIVE:
        raise HTTPException(
            409,
            f"Only active enrolments can be completed (current: {enrollment.status.value})",
        )
    enrollment.status = EnrollmentStatus.COMPLETED
    enrollment.completed_at = utc_now()
    record_audit(
        db,
        actor_user_id=actor_user_id,
        action="ENROLLMENT_COMPLETED",
        entity_type="enrollment",
        entity_id=enrollment.id,
    )
    db.commit()
    db.refresh(enrollment)
    return enrollment


def cancel_enrollment(
    db: Session, enrollment_id: int, reason: str, actor_user_id: int
) -> Enrollment:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.id == enrollment_id).with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")
    if enrollment.status not in (
        EnrollmentStatus.PENDING_PAYMENT,
        EnrollmentStatus.ACTIVE,
    ):
        raise HTTPException(
            409,
            f"Cannot cancel enrolment in {enrollment.status.value} state",
        )

    active_bookings = db.scalar(
        select(func.count(LessonBooking.id)).where(
            LessonBooking.enrollment_id == enrollment.id,
            LessonBooking.status.in_(
                [
                    LessonBookingStatus.SCHEDULED,
                    LessonBookingStatus.RESCHEDULED,
                    LessonBookingStatus.IN_PROGRESS,
                ]
            ),
        )
    )
    if active_bookings and active_bookings > 0:
        raise HTTPException(
            409,
            "Cancel or complete all scheduled lessons before cancelling enrolment",
        )

    prev_status = enrollment.status
    enrollment.status = EnrollmentStatus.CANCELLED
    enrollment.cancelled_at = utc_now()
    enrollment.cancellation_reason = reason.strip()

    record_audit(
        db,
        actor_user_id=actor_user_id,
        action="ENROLLMENT_CANCELLED",
        entity_type="enrollment",
        entity_id=enrollment.id,
        previous_values={"status": prev_status.value},
        new_values={"status": enrollment.status.value, "reason": enrollment.cancellation_reason},
    )
    db.commit()
    db.refresh(enrollment)
    return enrollment


def get_component_balance_locked(
    db: Session, enrollment_component_id: int
) -> tuple[EnrollmentComponent, int]:
    """Lock component row and compute authoritative credit balance."""
    component = db.scalar(
        select(EnrollmentComponent)
        .where(EnrollmentComponent.id == enrollment_component_id)
        .with_for_update()
    )
    if not component:
        raise HTTPException(404, "Enrolment component not found")
    balance = db.scalar(
        select(func.coalesce(func.sum(CreditLedgerEntry.delta), 0)).where(
            CreditLedgerEntry.enrollment_component_id == component.id
        )
    )
    return component, int(balance or 0)


def get_component_reserved_count(
    db: Session, enrollment_component_id: int, exclude_booking_id: int | None = None
) -> int:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    query = select(func.count(LessonBooking.id)).where(
        LessonBooking.enrollment_component_id == enrollment_component_id,
        LessonBooking.credit_consumed.is_(False),
        LessonBooking.status.in_(
            [
                LessonBookingStatus.SCHEDULED,
                LessonBookingStatus.RESCHEDULED,
                LessonBookingStatus.IN_PROGRESS,
            ]
        ),
    )
    if exclude_booking_id is not None:
        query = query.where(LessonBooking.id != exclude_booking_id)
    return int(db.scalar(query) or 0)


def consume_component_credit(
    db: Session,
    *,
    enrollment_id: int,
    enrollment_component_id: int,
    reason: CreditEntryReason,
    idempotency_key: str,
    notes: str,
    actor_user_id: int | None,
) -> CreditLedgerEntry:
    """Idempotently consume 1 credit while preventing negative balance."""
    existing = db.scalar(
        select(CreditLedgerEntry).where(
            CreditLedgerEntry.idempotency_key == idempotency_key
        )
    )
    if existing:
        return existing

    _, balance = get_component_balance_locked(db, enrollment_component_id)
    if balance < 1:
        raise HTTPException(
            409, "Insufficient lesson credit balance to consume"
        )

    entry = CreditLedgerEntry(
        enrollment_id=enrollment_id,
        enrollment_component_id=enrollment_component_id,
        delta=-1,
        reason=reason,
        notes=notes,
        idempotency_key=idempotency_key,
        created_by_id=actor_user_id,
    )
    db.add(entry)
    db.flush()
    return entry


def adjust_enrollment_credits(
    db: Session,
    *,
    enrollment_id: int,
    data: CreditAdjustmentRequest,
    actor_user_id: int,
) -> CreditLedgerEntry:
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.id == enrollment_id).with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")

    if data.idempotency_key:
        existing = db.scalar(
            select(CreditLedgerEntry).where(
                CreditLedgerEntry.idempotency_key == data.idempotency_key
            )
        )
        if existing:
            if existing.enrollment_id != enrollment_id:
                raise HTTPException(409, "Idempotency key belongs to another enrolment")
            return existing

    component, balance = get_component_balance_locked(db, data.enrollment_component_id)
    if component.enrollment_id != enrollment.id:
        raise HTTPException(400, "Component does not belong to this enrolment")

    if balance + data.delta < 0:
        raise HTTPException(
            409,
            f"Adjustment would make credit balance negative (current balance: {balance})",
        )

    entry = CreditLedgerEntry(
        enrollment_id=enrollment.id,
        enrollment_component_id=component.id,
        delta=data.delta,
        reason=data.reason,
        notes=data.notes.strip(),
        idempotency_key=data.idempotency_key,
        created_by_id=actor_user_id,
    )
    try:
        db.add(entry)
        db.flush()
        record_audit(
            db,
            actor_user_id=actor_user_id,
            action="CREDIT_LEDGER_ADJUSTED",
            entity_type="enrollment",
            entity_id=enrollment.id,
            new_values={
                "component_id": component.id,
                "delta": data.delta,
                "reason": data.reason.value,
                "notes": data.notes,
            },
        )
        db.commit()
        db.refresh(entry)
        return entry
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Credit adjustment conflicts with constraints")


def get_enrollment_credit_balances(
    db: Session,
    enrollment_id: int,
) -> list[dict]:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    granted_expression = func.coalesce(
        func.sum(
            case(
                (CreditLedgerEntry.delta > 0, CreditLedgerEntry.delta),
                else_=0,
            )
        ),
        0,
    )
    balance_expression = func.coalesce(func.sum(CreditLedgerEntry.delta), 0)

    rows = db.execute(
        select(EnrollmentComponent, granted_expression, balance_expression)
        .outerjoin(
            CreditLedgerEntry,
            CreditLedgerEntry.enrollment_component_id == EnrollmentComponent.id,
        )
        .where(EnrollmentComponent.enrollment_id == enrollment_id)
        .group_by(EnrollmentComponent.id)
        .order_by(EnrollmentComponent.id)
    ).all()

    reserved_rows = db.execute(
        select(
            LessonBooking.enrollment_component_id,
            func.count(LessonBooking.id),
        )
        .where(
            LessonBooking.enrollment_id == enrollment_id,
            LessonBooking.credit_consumed.is_(False),
            LessonBooking.status.in_(
                [
                    LessonBookingStatus.SCHEDULED,
                    LessonBookingStatus.RESCHEDULED,
                    LessonBookingStatus.IN_PROGRESS,
                ]
            ),
        )
        .group_by(LessonBooking.enrollment_component_id)
    ).all()
    reserved_map = {comp_id: int(cnt) for comp_id, cnt in reserved_rows if comp_id}

    result = []
    for component, granted, balance in rows:
        total_granted = int(granted)
        current_balance = int(balance)
        reserved = reserved_map.get(component.id, 0)
        result.append(
            {
                "component_id": component.id,
                "component_type": component.component_type,
                "label": component.label,
                "duration_minutes": component.duration_minutes,
                "vehicle_type": component.vehicle_type,
                "total_granted": total_granted,
                "total_used": total_granted - current_balance,
                "balance": current_balance,
                "reserved_for_upcoming": reserved,
                "available_to_book": current_balance - reserved,
            }
        )

    return result


def create_extra_lesson_purchase(
    db: Session,
    enrollment_id: int,
    data: ExtraLessonPurchaseCreate,
    created_by_id: int,
) -> ExtraLessonPurchase:
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.id == enrollment_id).with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")

    if enrollment.status not in (
        EnrollmentStatus.ACTIVE,
        EnrollmentStatus.COMPLETED,
    ):
        raise HTTPException(
            409,
            "Extra lessons require an active or completed enrolment",
        )

    driving_component = db.scalar(
        select(EnrollmentComponent)
        .where(
            EnrollmentComponent.enrollment_id == enrollment.id,
            EnrollmentComponent.component_type
            == CourseComponentType.DRIVING_LESSON.value,
        )
        .order_by(EnrollmentComponent.id)
        .limit(1)
    )
    if not driving_component:
        raise HTTPException(
            409, "This enrolment has no driving lesson component"
        )

    from app.modules.settings.service import get_school_settings

    unit_price = get_school_settings(db).extra_lesson_price
    total_price = (unit_price * Decimal(data.quantity)).quantize(Decimal("0.01"))

    purchase = ExtraLessonPurchase(
        enrollment_id=enrollment.id,
        enrollment_component_id=driving_component.id,
        quantity=data.quantity,
        unit_price=unit_price,
        total_price=total_price,
        status=ExtraLessonPurchaseStatus.PENDING_PAYMENT,
        created_by_id=created_by_id,
    )
    db.add(purchase)
    db.flush()

    record_audit(
        db,
        actor_user_id=created_by_id,
        action="EXTRA_LESSON_PURCHASE_CREATED",
        entity_type="extra_lesson_purchase",
        entity_id=purchase.id,
        new_values={
            "enrollment_id": enrollment.id,
            "quantity": purchase.quantity,
            "total_price": purchase.total_price,
        },
    )
    db.commit()
    db.refresh(purchase)
    return purchase


def grant_extra_lesson_credits(
    db: Session,
    *,
    purchase_id: int,
    actor_user_id: int,
    commit: bool = True,
) -> ExtraLessonPurchase:
    """Called once extra lesson purchase invoice payment is confirmed."""
    purchase = db.scalar(
        select(ExtraLessonPurchase)
        .where(ExtraLessonPurchase.id == purchase_id)
        .with_for_update()
    )
    if not purchase:
        raise HTTPException(404, "Extra lesson purchase not found")

    if purchase.status == ExtraLessonPurchaseStatus.PAID:
        return purchase

    if purchase.status == ExtraLessonPurchaseStatus.CANCELLED:
        raise HTTPException(409, "Cancelled extra lesson purchase cannot be paid")

    idem_key = f"extra_purchase:{purchase.id}:grant"
    existing_entry = db.scalar(
        select(CreditLedgerEntry).where(
            CreditLedgerEntry.idempotency_key == idem_key
        )
    )
    if not existing_entry:
        db.add(
            CreditLedgerEntry(
                enrollment_id=purchase.enrollment_id,
                enrollment_component_id=purchase.enrollment_component_id,
                delta=purchase.quantity,
                reason=CreditEntryReason.EXTRA_LESSON_PURCHASE,
                notes=f"Extra lessons purchase #{purchase.id}",
                idempotency_key=idem_key,
                created_by_id=actor_user_id,
            )
        )

    purchase.status = ExtraLessonPurchaseStatus.PAID
    purchase.paid_at = utc_now()

    record_audit(
        db,
        actor_user_id=actor_user_id,
        action="EXTRA_LESSON_CREDITS_GRANTED",
        entity_type="extra_lesson_purchase",
        entity_id=purchase.id,
        new_values={"quantity": purchase.quantity, "status": purchase.status.value},
    )

    if commit:
        db.commit()
        db.refresh(purchase)
    else:
        db.flush()
    return purchase


def serialize_course_offers_batch(db: Session, offers: list[CourseOffer]) -> list[dict]:
    if not offers:
        return []
    s_ids = list({o.student_id for o in offers})
    c_ids = list({o.recommended_course_id for o in offers})
    s_map = dict(
        db.execute(
            select(Student.id, Student.full_name).where(Student.id.in_(s_ids))
        ).all()
    )
    courses = db.scalars(select(Course).where(Course.id.in_(c_ids))).all()
    c_map = {c.id: c for c in courses}

    out = []
    for o in offers:
        course = c_map.get(o.recommended_course_id)
        out.append(
            {
                "id": o.id,
                "student_id": o.student_id,
                "student_name": s_map.get(o.student_id),
                "source_enrollment_id": o.source_enrollment_id,
                "source_licence_case_id": o.source_licence_case_id,
                "recommended_course_id": o.recommended_course_id,
                "recommended_course_code": course.code if course else None,
                "recommended_course_name": course.name if course else None,
                "recommended_course_price": course.price if course else None,
                "status": o.status,
                "offer_message": o.offer_message,
                "staff_follow_up_notes": o.staff_follow_up_notes,
                "converted_enrollment_id": o.converted_enrollment_id,
                "expires_at": o.expires_at,
                "responded_at": o.responded_at,
                "created_at": o.created_at,
            }
        )
    return out


def list_course_offers(
    db: Session,
    *,
    actor_user: User,
    student_id: int | None = None,
    status_filter: CourseOfferStatus | None = None,
) -> list[dict]:
    query = select(CourseOffer)
    if actor_user.role in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        pass
    elif actor_user.role == UserRole.STUDENT:
        query = query.join(Student, Student.id == CourseOffer.student_id).where(
            Student.user_id == actor_user.id
        )
    elif actor_user.role == UserRole.PARENT:
        query = (
            query.join(Student, Student.id == CourseOffer.student_id)
            .join(StudentGuardian, StudentGuardian.student_id == Student.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                Guardian.user_id == actor_user.id,
                StudentGuardian.can_view_progress.is_(True),
            )
            .distinct()
        )
    else:
        raise HTTPException(403, "Insufficient permissions to view course offers")

    if student_id is not None:
        query = query.where(CourseOffer.student_id == student_id)
    if status_filter is not None:
        query = query.where(CourseOffer.status == status_filter)
    offers = db.scalars(
        query.order_by(CourseOffer.created_at.desc(), CourseOffer.id.desc())
    ).all()
    return serialize_course_offers_batch(db, offers)


def create_course_offer(
    db: Session, data: CourseOfferCreate, actor_user: User
) -> dict:
    student = db.get(Student, data.student_id)
    if not student:
        raise HTTPException(404, "Student not found")
    course = db.get(Course, data.recommended_course_id)
    if not course or not course.is_active:
        raise HTTPException(404, "Active recommended course not found")

    existing = db.scalar(
        select(CourseOffer).where(
            CourseOffer.student_id == student.id,
            CourseOffer.recommended_course_id == course.id,
            CourseOffer.status.in_(
                [CourseOfferStatus.OFFERED, CourseOfferStatus.ACCEPTED]
            ),
        )
    )
    if existing:
        raise HTTPException(
            409, "An active offer for this course already exists for this learner"
        )

    offer = CourseOffer(
        student_id=student.id,
        source_enrollment_id=data.source_enrollment_id,
        source_licence_case_id=data.source_licence_case_id,
        recommended_course_id=course.id,
        status=CourseOfferStatus.OFFERED,
        offer_message=data.offer_message
        or f"Recommended next course: {course.name} (INR {course.price})",
        offered_by_id=actor_user.id,
        expires_at=utc_now() + timedelta(days=data.expires_in_days),
    )
    try:
        db.add(offer)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="COURSE_OFFER_CREATED",
            entity_type="course_offer",
            entity_id=offer.id,
            new_values={
                "student_id": student.id,
                "recommended_course_id": course.id,
            },
        )
        db.commit()
        db.refresh(offer)
        return serialize_course_offers_batch(db, [offer])[0]
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Duplicate active offer for this learner and course")


def auto_offer_next_course_for_licence_pass(
    db: Session,
    *,
    student_id: int,
    source_enrollment_id: int | None,
    source_licence_case_id: int,
    offered_by_id: int | None,
) -> CourseOffer | None:
    """Create a structured next-course offer without auto-enrolling on licence test pass."""
    source_code = ""
    if source_enrollment_id:
        src_enr = db.get(Enrollment, source_enrollment_id)
        if src_enr:
            source_code = src_enr.course_code_snapshot.upper()

    preferred_codes = (
        ["CAR_LEARNER", "CAR_LICENCE", "REFRESHER"]
        if "TWO" in source_code or "SCOOTER" in source_code
        else ["REFRESHER", "CAR_LEARNER", "TWO_WHEELER"]
    )
    active_courses = db.scalars(
        select(Course).where(Course.is_active.is_(True)).order_by(Course.id.asc())
    ).all()
    if not active_courses:
        return None
    by_code = {c.code.upper(): c for c in active_courses}

    chosen: Course | None = None
    for code in preferred_codes:
        if code in by_code and code != source_code:
            chosen = by_code[code]
            break
    if chosen is None:
        chosen = next(
            (c for c in active_courses if c.code.upper() != source_code),
            active_courses[0],
        )

    existing = db.scalar(
        select(CourseOffer).where(
            CourseOffer.student_id == student_id,
            CourseOffer.recommended_course_id == chosen.id,
            CourseOffer.status.in_(
                [CourseOfferStatus.OFFERED, CourseOfferStatus.ACCEPTED]
            ),
        )
    )
    if existing:
        return existing

    offer = CourseOffer(
        student_id=student_id,
        source_enrollment_id=source_enrollment_id,
        source_licence_case_id=source_licence_case_id,
        recommended_course_id=chosen.id,
        status=CourseOfferStatus.OFFERED,
        offer_message=(
            f"Congratulations on passing your driving test! You are eligible for {chosen.name} "
            f"(INR {chosen.price}). Accept if you would like reception to set up your next enrolment."
        ),
        offered_by_id=offered_by_id,
        expires_at=utc_now() + timedelta(days=90),
    )
    db.add(offer)
    db.flush()
    return offer


def respond_to_course_offer(
    db: Session,
    *,
    offer_id: int,
    data: CourseOfferRespondRequest,
    actor_user: User,
) -> dict:
    offer = db.scalar(
        select(CourseOffer).where(CourseOffer.id == offer_id).with_for_update()
    )
    if not offer:
        raise HTTPException(404, "Course offer not found")

    student = db.get(Student, offer.student_id)
    if actor_user.role == UserRole.STUDENT:
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only respond to your own course offers")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions")

    if offer.status in (CourseOfferStatus.CONVERTED, CourseOfferStatus.EXPIRED):
        raise HTTPException(409, f"Cannot respond to {offer.status.value} course offer")

    now = utc_now()
    if offer.expires_at and offer.expires_at < now and data.accept:
        offer.status = CourseOfferStatus.EXPIRED
        db.commit()
        raise HTTPException(409, "Course offer has expired")

    if not data.accept:
        offer.status = CourseOfferStatus.DECLINED
        offer.responded_at = now
        offer.responded_by_id = actor_user.id
        if data.notes:
            offer.staff_follow_up_notes = data.notes.strip()
        record_audit(
            db,
            actor_user=actor_user,
            action="COURSE_OFFER_DECLINED",
            entity_type="course_offer",
            entity_id=offer.id,
        )
        db.commit()
        db.refresh(offer)
        return serialize_course_offers_batch(db, [offer])[0]

    offer.responded_at = now
    offer.responded_by_id = actor_user.id
    if data.notes:
        offer.staff_follow_up_notes = data.notes.strip()

    if data.create_enrollment_consent:
        if actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.STUDENT):
            raise HTTPException(403, "Not authorised to create enrolment from offer")
        enr = create_enrollment(
            db,
            EnrollmentCreate(student_id=offer.student_id, course_id=offer.recommended_course_id, quantity=1),
            created_by_id=actor_user.id,
            commit=False,
        )
        offer.status = CourseOfferStatus.CONVERTED
        offer.converted_enrollment_id = enr.id
        record_audit(
            db,
            actor_user=actor_user,
            action="COURSE_OFFER_CONVERTED",
            entity_type="course_offer",
            entity_id=offer.id,
            new_values={"converted_enrollment_id": enr.id},
        )
    else:
        offer.status = CourseOfferStatus.ACCEPTED
        record_audit(
            db,
            actor_user=actor_user,
            action="COURSE_OFFER_ACCEPTED",
            entity_type="course_offer",
            entity_id=offer.id,
        )
    db.commit()
    db.refresh(offer)
    return serialize_course_offers_batch(db, [offer])[0]


def follow_up_course_offer(
    db: Session,
    *,
    offer_id: int,
    data: CourseOfferFollowUpRequest,
    actor_user: User,
) -> dict:
    offer = db.scalar(
        select(CourseOffer).where(CourseOffer.id == offer_id).with_for_update()
    )
    if not offer:
        raise HTTPException(404, "Course offer not found")
    if offer.status == CourseOfferStatus.CONVERTED:
        raise HTTPException(409, "Converted offer cannot be altered")
    if data.status == CourseOfferStatus.CONVERTED:
        raise HTTPException(
            422, "Use respond endpoint with explicit learner consent to convert an offer"
        )
    offer.staff_follow_up_notes = data.staff_follow_up_notes.strip()
    if data.status is not None:
        offer.status = data.status
    record_audit(
        db,
        actor_user=actor_user,
        action="COURSE_OFFER_FOLLOW_UP",
        entity_type="course_offer",
        entity_id=offer.id,
        new_values={"status": offer.status.value},
    )
    db.commit()
    db.refresh(offer)
    return serialize_course_offers_batch(db, [offer])[0]
