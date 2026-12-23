import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.modules.finance.models import Invoice, InvoiceStatus, Payment
from app.modules.finance.schemas import (
    EnrollmentInvoiceCreate,
    ExtraLessonInvoiceCreate,
    InvoiceCreate,
    InvoiceListResponse,
    InvoiceResponse,
    PaymentRecordRequest,
    PaymentResponse,
    RefundCreateRequest,
    RefundResponse,
)
from app.modules.finance.service import (
    create_invoice,
    create_invoice_from_enrollment,
    create_invoice_from_extra_lesson,
    get_reconciliation_report,
    process_refund,
    record_payment,
    serialize_invoice,
    serialize_invoices_batch,
)
from app.modules.identity.models import User, UserRole
from app.modules.students.models import Guardian, Student, StudentGuardian

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


def _visible_invoices_query(db: Session, user: User):
    query = select(Invoice)
    if user.role in STAFF_ROLES:
        return query
    if user.role == UserRole.STUDENT:
        return query.join(Student, Student.id == Invoice.student_id).where(
            Student.user_id == user.id
        )
    if user.role == UserRole.PARENT:
        return (
            query.join(Student, Student.id == Invoice.student_id)
            .join(StudentGuardian, StudentGuardian.student_id == Student.id)
            .join(Guardian, Guardian.id == StudentGuardian.guardian_id)
            .where(
                Guardian.user_id == user.id,
                StudentGuardian.can_view_payments.is_(True),
            )
            .distinct()
        )
    raise HTTPException(403, "Not authorised to access financial records")


@router.post(
    "/invoices",
    response_model=InvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_manual_invoice(
    data: InvoiceCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_invoice(db, data, current_user)


@router.post(
    "/invoices/from-enrollment/{enrollment_id}",
    response_model=InvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_enrollment_invoice(
    enrollment_id: int,
    data: EnrollmentInvoiceCreate | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_invoice_from_enrollment(
        db,
        enrollment_id=enrollment_id,
        data=data or EnrollmentInvoiceCreate(),
        actor_user=current_user,
    )


@router.post(
    "/invoices/from-extra-lesson/{purchase_id}",
    response_model=InvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_extra_lesson_invoice(
    purchase_id: int,
    data: ExtraLessonInvoiceCreate | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_invoice_from_extra_lesson(
        db,
        purchase_id=purchase_id,
        data=data or ExtraLessonInvoiceCreate(),
        actor_user=current_user,
    )


@router.get("/invoices", response_model=InvoiceListResponse)
def list_invoices(
    student_id: int | None = None,
    invoice_status: InvoiceStatus | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = _visible_invoices_query(db, current_user)
    if student_id is not None:
        query = query.where(Invoice.student_id == student_id)
    if invoice_status is not None:
        query = query.where(Invoice.status == invoice_status)

    query = query.order_by(Invoice.issued_at.desc(), Invoice.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": serialize_invoices_batch(db, items),
    }


@router.get("/reconciliation")
def payment_reconciliation(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_reconciliation_report(db)


@router.get("/invoices/{invoice_id}", response_model=InvoiceResponse)
def get_invoice(
    invoice_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    invoice = db.scalar(
        _visible_invoices_query(db, current_user).where(Invoice.id == invoice_id)
    )
    if not invoice:
        raise HTTPException(404, "Invoice not found")
    return serialize_invoice(db, invoice)


@router.post(
    "/invoices/{invoice_id}/payments",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
def pay_invoice(
    invoice_id: int,
    data: PaymentRecordRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_payment(
        db, invoice_id=invoice_id, data=data, actor_user=current_user
    )


@router.post(
    "/invoices/{invoice_id}/refunds",
    response_model=RefundResponse,
    status_code=status.HTTP_201_CREATED,
)
def refund_invoice(
    invoice_id: int,
    data: RefundCreateRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return process_refund(
        db, invoice_id=invoice_id, data=data, actor_user=current_user
    )


@router.get("/payments/{payment_id}/receipt")
def get_payment_receipt(
    payment_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    payment = db.get(Payment, payment_id)
    if not payment:
        raise HTTPException(404, "Payment not found")
    invoice = db.scalar(
        _visible_invoices_query(db, current_user).where(
            Invoice.id == payment.invoice_id
        )
    )
    if not invoice:
        raise HTTPException(404, "Payment receipt not found")
    serialized_inv = serialize_invoice(db, invoice)
    return {
        "receipt_number": payment.receipt_number,
        "paid_at": payment.paid_at,
        "amount_paid": payment.amount,
        "payment_method": payment.payment_method.value,
        "reference_number": payment.reference_number,
        "invoice": serialized_inv,
    }


@router.get("/export/invoices.csv")
def export_invoices_csv(
    student_id: int | None = None,
    invoice_status: InvoiceStatus | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = _visible_invoices_query(db, current_user)
    if student_id is not None:
        query = query.where(Invoice.student_id == student_id)
    if invoice_status is not None:
        query = query.where(Invoice.status == invoice_status)

    invoices = db.scalars(
        query.order_by(Invoice.issued_at.desc(), Invoice.id.desc())
    ).all()
    rows = serialize_invoices_batch(db, list(invoices))

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Invoice Number",
            "Issued At",
            "Student Name",
            "School Fee Subtotal (INR)",
            "GST Tax (INR)",
            "Govt/RTO Fee (INR)",
            "Total Amount (INR)",
            "Paid Amount (INR)",
            "Refunded Amount (INR)",
            "Outstanding Balance (INR)",
            "Status",
        ]
    )
    for inv in rows:
        writer.writerow(
            [
                inv["invoice_number"],
                inv["issued_at"].isoformat() if inv.get("issued_at") else "",
                inv.get("student_name") or inv["student_id"],
                inv["subtotal_amount"],
                inv["tax_amount"],
                inv["govt_fee_amount"],
                inv["total_amount"],
                inv["paid_amount"],
                inv["refunded_amount"],
                inv["outstanding_balance"],
                inv["status"].value if hasattr(inv["status"], "value") else inv["status"],
            ]
        )

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="firstgear_invoices.csv"'
        },
    )
