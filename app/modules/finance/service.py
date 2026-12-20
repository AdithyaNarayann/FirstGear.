from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.courses.models import (
    CoursePricingModel,
    Enrollment,
    EnrollmentStatus,
    ExtraLessonPurchase,
    ExtraLessonPurchaseStatus,
)
from app.modules.courses.service import (
    activate_enrollment,
    grant_extra_lesson_credits,
)
from app.modules.finance.models import (
    Invoice,
    InvoiceLineItem,
    InvoiceStatus,
    Payment,
    PaymentStatus,
    Refund,
    RevenueCategory,
)
from app.modules.finance.schemas import (
    EnrollmentInvoiceCreate,
    ExtraLessonInvoiceCreate,
    InvoiceCreate,
    InvoiceLineItemInput,
    PaymentRecordRequest,
    RefundCreateRequest,
)
from app.modules.identity.models import User
from app.modules.notifications.service import enqueue_notification
from app.modules.students.models import Guardian, Student, StudentGuardian

TWO_PLACES = Decimal("0.01")


def _q(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _compute_outstanding(invoice: Invoice) -> Decimal:
    net_paid = _q(invoice.paid_amount - invoice.refunded_amount)
    return _q(invoice.total_amount - net_paid)


def serialize_invoices_batch(db: Session, invoices: list[Invoice]) -> list[dict]:
    if not invoices:
        return []
    inv_ids = [inv.id for inv in invoices]
    student_ids = list({inv.student_id for inv in invoices})
    student_rows = db.execute(
        select(Student.id, Student.full_name).where(Student.id.in_(student_ids))
    ).all()
    student_names = {sid: name for sid, name in student_rows}

    items_rows = db.scalars(
        select(InvoiceLineItem)
        .where(InvoiceLineItem.invoice_id.in_(inv_ids))
        .order_by(InvoiceLineItem.id.asc())
    ).all()
    payments_rows = db.scalars(
        select(Payment)
        .where(Payment.invoice_id.in_(inv_ids))
        .order_by(Payment.paid_at.asc(), Payment.id.asc())
    ).all()
    refunds_rows = db.scalars(
        select(Refund)
        .where(Refund.invoice_id.in_(inv_ids))
        .order_by(Refund.refunded_at.asc(), Refund.id.asc())
    ).all()

    items_map: dict[int, list] = defaultdict(list)
    pay_map: dict[int, list] = defaultdict(list)
    ref_map: dict[int, list] = defaultdict(list)
    for row in items_rows:
        items_map[row.invoice_id].append(row)
    for row in payments_rows:
        pay_map[row.invoice_id].append(row)
    for row in refunds_rows:
        ref_map[row.invoice_id].append(row)

    result = []
    for inv in invoices:
        result.append(
            {
                "id": inv.id,
                "invoice_number": inv.invoice_number,
                "student_id": inv.student_id,
                "student_name": student_names.get(inv.student_id),
                "enrollment_id": inv.enrollment_id,
                "extra_lesson_purchase_id": inv.extra_lesson_purchase_id,
                "currency": inv.currency,
                "subtotal_amount": inv.subtotal_amount,
                "tax_amount": inv.tax_amount,
                "govt_fee_amount": inv.govt_fee_amount,
                "total_amount": inv.total_amount,
                "paid_amount": inv.paid_amount,
                "refunded_amount": inv.refunded_amount,
                "outstanding_balance": _compute_outstanding(inv),
                "status": inv.status,
                "due_date": inv.due_date,
                "issued_at": inv.issued_at,
                "notes": inv.notes,
                "line_items": items_map.get(inv.id, []),
                "payments": pay_map.get(inv.id, []),
                "refunds": ref_map.get(inv.id, []),
            }
        )
    return result


def serialize_invoice(db: Session, invoice: Invoice) -> dict:
    return serialize_invoices_batch(db, [invoice])[0]


def _build_invoice_with_lines(
    db: Session,
    *,
    student_id: int,
    enrollment_id: int | None,
    extra_lesson_purchase_id: int | None,
    line_inputs: list[InvoiceLineItemInput],
    due_date: date | None,
    notes: str | None,
    actor_user: User,
) -> Invoice:
    student = db.get(Student, student_id)
    if not student:
        raise HTTPException(404, "Student not found")

    from app.modules.settings.service import get_school_settings

    school_cfg = get_school_settings(db)
    subtotal_school = Decimal("0.00")
    tax_total = Decimal("0.00")
    govt_total = Decimal("0.00")
    built_lines: list[InvoiceLineItem] = []

    for item in line_inputs:
        unit_price = _q(item.unit_price)
        line_sub = _q(unit_price * Decimal(item.quantity))

        if item.is_govt_fee or item.category == RevenueCategory.GOVT_RTO_FEE:
            is_govt = True
            is_taxable = False
            rate = Decimal("0.00")
            line_tax = Decimal("0.00")
            govt_total += line_sub
        else:
            is_govt = False
            is_taxable = item.is_taxable
            if is_taxable:
                rate = _q(
                    item.tax_rate_percent
                    if item.tax_rate_percent is not None
                    else school_cfg.default_tax_rate_percent
                )
                line_tax = _q(line_sub * rate / Decimal("100.00"))
            else:
                rate = Decimal("0.00")
                line_tax = Decimal("0.00")
            subtotal_school += line_sub
            tax_total += line_tax

        built_lines.append(
            InvoiceLineItem(
                category=item.category,
                description=item.description.strip(),
                quantity=item.quantity,
                unit_price=unit_price,
                is_govt_fee=is_govt,
                is_taxable=is_taxable,
                tax_rate_percent=rate,
                line_subtotal=line_sub,
                line_tax=line_tax,
                line_total=_q(line_sub + line_tax),
            )
        )

    total_amount = _q(subtotal_school + tax_total + govt_total)
    if total_amount <= Decimal("0.00"):
        raise HTTPException(422, "Invoice total_amount must be greater than zero")

    invoice = Invoice(
        invoice_number=f"FG-INV-{uuid4().hex[:10].upper()}",
        student_id=student.id,
        enrollment_id=enrollment_id,
        extra_lesson_purchase_id=extra_lesson_purchase_id,
        currency="INR",
        subtotal_amount=_q(subtotal_school),
        tax_amount=_q(tax_total),
        govt_fee_amount=_q(govt_total),
        total_amount=total_amount,
        paid_amount=Decimal("0.00"),
        refunded_amount=Decimal("0.00"),
        status=InvoiceStatus.ISSUED,
        due_date=due_date,
        issued_at=utc_now(),
        notes=notes,
        created_by_id=actor_user.id,
    )
    db.add(invoice)
    db.flush()

    for line in built_lines:
        line.invoice_id = invoice.id
        db.add(line)

    record_audit(
        db,
        actor_user=actor_user,
        action="INVOICE_CREATED",
        entity_type="invoice",
        entity_id=invoice.id,
        new_values={
            "invoice_number": invoice.invoice_number,
            "student_id": student.id,
            "subtotal_amount": invoice.subtotal_amount,
            "tax_amount": invoice.tax_amount,
            "govt_fee_amount": invoice.govt_fee_amount,
            "total_amount": invoice.total_amount,
        },
    )
    db.commit()
    db.refresh(invoice)
    return invoice


def create_invoice(
    db: Session, data: InvoiceCreate, actor_user: User
) -> dict:
    if data.enrollment_id is not None:
        enr = db.get(Enrollment, data.enrollment_id)
        if not enr or enr.student_id != data.student_id:
            raise HTTPException(400, "Enrolment does not belong to this student")
    inv = _build_invoice_with_lines(
        db,
        student_id=data.student_id,
        enrollment_id=data.enrollment_id,
        extra_lesson_purchase_id=None,
        line_inputs=data.line_items,
        due_date=data.due_date,
        notes=data.notes,
        actor_user=actor_user,
    )
    return serialize_invoice(db, inv)


def create_invoice_from_enrollment(
    db: Session,
    *,
    enrollment_id: int,
    data: EnrollmentInvoiceCreate,
    actor_user: User,
) -> dict:
    enrollment = db.scalar(
        select(Enrollment).where(Enrollment.id == enrollment_id).with_for_update()
    )
    if not enrollment:
        raise HTTPException(404, "Enrolment not found")
    if enrollment.status == EnrollmentStatus.CANCELLED:
        raise HTTPException(409, "Cannot invoice a cancelled enrolment")

    existing = db.scalar(
        select(Invoice).where(
            Invoice.enrollment_id == enrollment.id,
            Invoice.extra_lesson_purchase_id.is_(None),
            Invoice.status != InvoiceStatus.VOID,
        )
    )
    if existing:
        raise HTTPException(
            409,
            f"An active invoice ({existing.invoice_number}) already exists for this enrolment",
        )

    from app.modules.courses.models import Course

    course = db.get(Course, enrollment.course_id)
    category = (
        RevenueCategory.REFRESHER_LESSON
        if (
            course
            and course.pricing_model == CoursePricingModel.PER_LESSON
        )
        or "REFRESHER" in enrollment.course_code_snapshot.upper()
        else RevenueCategory.COURSE_FEE
    )

    included_govt_unit = _q(
        min(enrollment.included_govt_fee_snapshot, enrollment.unit_price_snapshot)
    )
    school_unit = _q(enrollment.unit_price_snapshot - included_govt_unit)

    lines: list[InvoiceLineItemInput] = []
    if school_unit > Decimal("0.00"):
        lines.append(
            InvoiceLineItemInput(
                category=category,
                description=f"{enrollment.course_name_snapshot} ({enrollment.enrollment_number}) - School Training Fee",
                quantity=enrollment.quantity,
                unit_price=school_unit,
                is_govt_fee=False,
                is_taxable=data.is_taxable,
                tax_rate_percent=data.tax_rate_percent,
            )
        )

    if included_govt_unit > Decimal("0.00"):
        lines.append(
            InvoiceLineItemInput(
                category=RevenueCategory.GOVT_RTO_FEE,
                description="Included Government RTO Licence & Test Fee Allocation",
                quantity=enrollment.quantity,
                unit_price=included_govt_unit,
                is_govt_fee=True,
                is_taxable=False,
                tax_rate_percent=Decimal("0.00"),
            )
        )

    if data.govt_rto_fee_amount > Decimal("0.00"):
        lines.append(
            InvoiceLineItemInput(
                category=RevenueCategory.GOVT_RTO_FEE,
                description=data.govt_rto_fee_description,
                quantity=1,
                unit_price=data.govt_rto_fee_amount,
                is_govt_fee=True,
                is_taxable=False,
                tax_rate_percent=Decimal("0.00"),
            )
        )

    inv = _build_invoice_with_lines(
        db,
        student_id=enrollment.student_id,
        enrollment_id=enrollment.id,
        extra_lesson_purchase_id=None,
        line_inputs=lines,
        due_date=data.due_date,
        notes=data.notes,
        actor_user=actor_user,
    )
    return serialize_invoice(db, inv)


def create_invoice_from_extra_lesson(
    db: Session,
    *,
    purchase_id: int,
    data: ExtraLessonInvoiceCreate,
    actor_user: User,
) -> dict:
    purchase = db.scalar(
        select(ExtraLessonPurchase)
        .where(ExtraLessonPurchase.id == purchase_id)
        .with_for_update()
    )
    if not purchase:
        raise HTTPException(404, "Extra lesson purchase not found")
    if purchase.status == ExtraLessonPurchaseStatus.CANCELLED:
        raise HTTPException(409, "Cannot invoice a cancelled extra lesson purchase")

    existing = db.scalar(
        select(Invoice).where(
            Invoice.extra_lesson_purchase_id == purchase.id,
            Invoice.status != InvoiceStatus.VOID,
        )
    )
    if existing:
        raise HTTPException(
            409,
            f"An active invoice ({existing.invoice_number}) already exists for this extra lesson purchase",
        )

    enrollment = db.get(Enrollment, purchase.enrollment_id)
    lines = [
        InvoiceLineItemInput(
            category=RevenueCategory.EXTRA_LESSON,
            description=f"Extra driving lessons ({purchase.quantity} x INR {purchase.unit_price})",
            quantity=purchase.quantity,
            unit_price=purchase.unit_price,
            is_govt_fee=False,
            is_taxable=data.is_taxable,
            tax_rate_percent=data.tax_rate_percent,
        )
    ]

    inv = _build_invoice_with_lines(
        db,
        student_id=enrollment.student_id,
        enrollment_id=enrollment.id,
        extra_lesson_purchase_id=purchase.id,
        line_inputs=lines,
        due_date=data.due_date,
        notes=data.notes,
        actor_user=actor_user,
    )
    return serialize_invoice(db, inv)


def record_payment(
    db: Session,
    *,
    invoice_id: int,
    data: PaymentRecordRequest,
    actor_user: User,
) -> Payment:
    if data.idempotency_key:
        existing_pay = db.scalar(
            select(Payment).where(Payment.idempotency_key == data.idempotency_key)
        )
        if existing_pay:
            if (
                existing_pay.invoice_id != invoice_id
                or existing_pay.amount != _q(data.amount)
            ):
                raise HTTPException(
                    409,
                    "Idempotency key already used with different invoice or amount",
                )
            return existing_pay

    invoice = db.scalar(
        select(Invoice).where(Invoice.id == invoice_id).with_for_update()
    )
    if not invoice:
        raise HTTPException(404, "Invoice not found")

    if invoice.status in (InvoiceStatus.VOID, InvoiceStatus.REFUNDED):
        raise HTTPException(
            409, f"Cannot record payment on {invoice.status.value} invoice"
        )

    pay_amount = _q(data.amount)
    outstanding = _compute_outstanding(invoice)
    if outstanding <= Decimal("0.00"):
        raise HTTPException(409, "Invoice is already paid in full")
    if pay_amount > outstanding:
        raise HTTPException(
            400,
            f"Payment amount ({pay_amount}) exceeds outstanding balance ({outstanding})",
        )

    payment = Payment(
        receipt_number=f"FG-RCPT-{uuid4().hex[:10].upper()}",
        invoice_id=invoice.id,
        student_id=invoice.student_id,
        amount=pay_amount,
        payment_method=data.payment_method,
        status=PaymentStatus.CONFIRMED,
        reference_number=data.reference_number,
        idempotency_key=data.idempotency_key,
        paid_at=utc_now(),
        notes=data.notes,
        recorded_by_id=actor_user.id,
    )

    try:
        db.add(payment)
        db.flush()

        invoice.paid_amount = _q(invoice.paid_amount + pay_amount)
        new_outstanding = _compute_outstanding(invoice)
        new_net_paid = _q(invoice.paid_amount - invoice.refunded_amount)

        if new_outstanding == Decimal("0.00"):
            invoice.status = InvoiceStatus.PAID
        elif new_net_paid > Decimal("0.00"):
            invoice.status = InvoiceStatus.PARTIALLY_PAID

        # Enrolment activation check
        if invoice.enrollment_id is not None and invoice.extra_lesson_purchase_id is None:
            enrollment = db.scalar(
                select(Enrollment)
                .where(Enrollment.id == invoice.enrollment_id)
                .with_for_update()
            )
            if enrollment and enrollment.status == EnrollmentStatus.PENDING_PAYMENT:
                from app.modules.settings.service import get_school_settings

                min_pct = get_school_settings(db).min_activation_payment_percent
                required_ratio = min_pct / Decimal("100.00")
                min_required = _q(invoice.total_amount * required_ratio)
                if new_net_paid >= min_required:
                    activate_enrollment(
                        db,
                        enrollment_id=enrollment.id,
                        activated_by_id=actor_user.id,
                        verified_by_payment=True,
                        commit=False,
                    )

        # Extra lesson credit grant on full payment
        if (
            invoice.extra_lesson_purchase_id is not None
            and new_outstanding == Decimal("0.00")
        ):
            grant_extra_lesson_credits(
                db,
                purchase_id=invoice.extra_lesson_purchase_id,
                actor_user_id=actor_user.id,
                commit=False,
            )

        student = db.get(Student, invoice.student_id)
        if student:
            enqueue_notification(
                db,
                event_type="payment_receipt",
                recipient_user_id=student.user_id,
                recipient_address=student.email or student.phone,
                subject=f"Payment receipt {payment.receipt_number}",
                body=(
                    f"Received INR {payment.amount} via {payment.payment_method.value} "
                    f"for invoice {invoice.invoice_number}. Outstanding balance: INR {new_outstanding}."
                ),
                payload={
                    "payment_id": payment.id,
                    "invoice_id": invoice.id,
                    "outstanding_balance": str(new_outstanding),
                },
                idempotency_key=f"payment_receipt:{payment.id}",
            )
            permitted_guardians = db.scalars(
                select(Guardian)
                .join(StudentGuardian, StudentGuardian.guardian_id == Guardian.id)
                .where(
                    StudentGuardian.student_id == student.id,
                    StudentGuardian.can_receive_notifications.is_(True),
                    StudentGuardian.can_view_payments.is_(True),
                )
            ).all()
            for g in permitted_guardians:
                enqueue_notification(
                    db,
                    event_type="payment_receipt_guardian",
                    recipient_user_id=g.user_id,
                    recipient_address=g.email or g.phone,
                    subject=f"Payment receipt {payment.receipt_number} ({student.full_name})",
                    body=(
                        f"Payment of INR {payment.amount} received via {payment.payment_method.value} "
                        f"for {student.full_name}'s invoice {invoice.invoice_number}. "
                        f"Remaining balance: INR {new_outstanding}."
                    ),
                    payload={"payment_id": payment.id, "student_id": student.id},
                    idempotency_key=f"payment_receipt:{payment.id}:guardian:{g.id}",
                )

        record_audit(
            db,
            actor_user=actor_user,
            action="PAYMENT_RECORDED",
            entity_type="payment",
            entity_id=payment.id,
            new_values={
                "invoice_id": invoice.id,
                "amount": payment.amount,
                "method": payment.payment_method.value,
                "invoice_status": invoice.status.value,
                "outstanding_balance": new_outstanding,
            },
        )
        db.commit()
        db.refresh(payment)
        return payment
    except IntegrityError:
        db.rollback()
        if data.idempotency_key:
            existing = db.scalar(
                select(Payment).where(
                    Payment.idempotency_key == data.idempotency_key
                )
            )
            if existing:
                if existing.invoice_id != invoice_id or existing.amount != pay_amount:
                    raise HTTPException(
                        409,
                        "Idempotency key already used with different invoice or amount",
                    )
                return existing
        raise HTTPException(409, "Payment conflicts with existing transaction")


def process_refund(
    db: Session,
    *,
    invoice_id: int,
    data: RefundCreateRequest,
    actor_user: User,
) -> Refund:
    if data.idempotency_key:
        existing = db.scalar(
            select(Refund).where(Refund.idempotency_key == data.idempotency_key)
        )
        if existing:
            if existing.invoice_id != invoice_id or existing.amount != _q(data.amount):
                raise HTTPException(409, "Idempotency key mismatch on refund")
            return existing

    invoice = db.scalar(
        select(Invoice).where(Invoice.id == invoice_id).with_for_update()
    )
    if not invoice:
        raise HTTPException(404, "Invoice not found")

    if data.payment_id is not None:
        payment = db.get(Payment, data.payment_id)
        if not payment or payment.invoice_id != invoice.id:
            raise HTTPException(400, "Payment does not belong to this invoice")

    refund_amount = _q(data.amount)
    net_paid = _q(invoice.paid_amount - invoice.refunded_amount)
    if refund_amount > net_paid:
        raise HTTPException(
            400,
            f"Refund amount ({refund_amount}) exceeds refundable net paid balance ({net_paid})",
        )

    refund = Refund(
        refund_number=f"FG-REF-{uuid4().hex[:10].upper()}",
        invoice_id=invoice.id,
        payment_id=data.payment_id,
        amount=refund_amount,
        refund_method=data.refund_method,
        reason=data.reason.strip(),
        idempotency_key=data.idempotency_key,
        refunded_at=utc_now(),
        processed_by_id=actor_user.id,
    )
    db.add(refund)
    db.flush()

    invoice.refunded_amount = _q(invoice.refunded_amount + refund_amount)
    remaining_net_paid = _q(invoice.paid_amount - invoice.refunded_amount)
    if remaining_net_paid == Decimal("0.00"):
        invoice.status = InvoiceStatus.REFUNDED
    else:
        invoice.status = InvoiceStatus.PARTIALLY_PAID

    record_audit(
        db,
        actor_user=actor_user,
        action="REFUND_PROCESSED",
        entity_type="refund",
        entity_id=refund.id,
        new_values={
            "invoice_id": invoice.id,
            "amount": refund.amount,
            "reason": refund.reason,
            "invoice_status": invoice.status.value,
        },
    )
    db.commit()
    db.refresh(refund)
    return refund


def get_reconciliation_report(db: Session) -> dict:
    by_method_rows = db.execute(
        select(
            Payment.payment_method,
            func.count(Payment.id),
            func.coalesce(func.sum(Payment.amount), 0),
        )
        .where(Payment.status == PaymentStatus.CONFIRMED)
        .group_by(Payment.payment_method)
    ).all()

    total_invoiced, total_paid_col, total_refunded_col, total_tax, total_govt = db.execute(
        select(
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.coalesce(func.sum(Invoice.paid_amount), 0),
            func.coalesce(func.sum(Invoice.refunded_amount), 0),
            func.coalesce(func.sum(Invoice.tax_amount), 0),
            func.coalesce(func.sum(Invoice.govt_fee_amount), 0),
        ).where(Invoice.status != InvoiceStatus.VOID)
    ).one()

    total_payments_table = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.status == PaymentStatus.CONFIRMED
        )
    )
    total_refunds_table = db.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0))
    )

    invoiced = _q(Decimal(str(total_invoiced)))
    paid = _q(Decimal(str(total_payments_table or 0)))
    refunded = _q(Decimal(str(total_refunds_table or 0)))
    net_collected = _q(paid - refunded)
    outstanding = _q(invoiced - net_collected)

    return {
        "total_invoiced": invoiced,
        "total_tax_billed": _q(Decimal(str(total_tax))),
        "total_govt_fees_billed": _q(Decimal(str(total_govt))),
        "total_payments_collected": paid,
        "total_refunds": refunded,
        "net_collected": net_collected,
        "outstanding_receivables": outstanding,
        "ledger_balances_match": (
            _q(Decimal(str(total_paid_col))) == paid
            and _q(Decimal(str(total_refunded_col))) == refunded
        ),
        "by_payment_method": [
            {
                "payment_method": method.value,
                "count": int(cnt),
                "amount": _q(Decimal(str(amt))),
            }
            for method, cnt, amt in by_method_rows
        ],
    }
