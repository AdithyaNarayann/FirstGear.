from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.timezone import local_date_range_to_utc, utc_now
from app.modules.audit.service import record_audit
from app.modules.identity.models import User
from app.modules.instructors.models import CompensationModel, Instructor
from app.modules.payroll.models import (
    InstructorPayroll,
    PayrollLessonItem,
    PayrollStatus,
)
from app.modules.payroll.schemas import (
    PayrollAdjustRequest,
    PayrollGenerateRequest,
    PayrollPayRequest,
)
from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

TWO_PLACES = Decimal("0.01")


def _q(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def serialize_payroll(db: Session, payroll: InstructorPayroll) -> dict:
    items = db.scalars(
        select(PayrollLessonItem)
        .where(PayrollLessonItem.payroll_id == payroll.id)
        .order_by(PayrollLessonItem.id.asc())
    ).all()
    return {
        "id": payroll.id,
        "payroll_number": payroll.payroll_number,
        "instructor_id": payroll.instructor_id,
        "period_start": payroll.period_start,
        "period_end": payroll.period_end,
        "completed_lessons_count": payroll.completed_lessons_count,
        "total_teaching_minutes": payroll.total_teaching_minutes,
        "total_teaching_hours": payroll.total_teaching_hours,
        "compensation_model_snapshot": payroll.compensation_model_snapshot,
        "rate_snapshot": payroll.rate_snapshot,
        "gross_amount": payroll.gross_amount,
        "adjustments_amount": payroll.adjustments_amount,
        "adjustment_notes": payroll.adjustment_notes,
        "net_amount": payroll.net_amount,
        "status": payroll.status,
        "paid_at": payroll.paid_at,
        "payment_reference": payroll.payment_reference,
        "created_at": payroll.created_at,
        "items": items,
    }


def generate_instructor_payroll(
    db: Session, data: PayrollGenerateRequest, actor_user: User
) -> dict:
    instructor = db.scalar(
        select(Instructor)
        .where(Instructor.id == data.instructor_id)
        .with_for_update()
    )
    if not instructor:
        raise HTTPException(404, "Instructor not found")

    existing = db.scalar(
        select(InstructorPayroll).where(
            InstructorPayroll.instructor_id == instructor.id,
            InstructorPayroll.period_start == data.period_start,
            InstructorPayroll.period_end == data.period_end,
            InstructorPayroll.status != PayrollStatus.CANCELLED,
        )
    )
    if existing:
        raise HTTPException(
            409,
            "An active payroll record already exists for this instructor and pay period",
        )

    start_utc, end_utc = local_date_range_to_utc(data.period_start, data.period_end)

    already_paid_subq = select(PayrollLessonItem.booking_id)
    bookings = db.scalars(
        select(LessonBooking)
        .where(
            LessonBooking.instructor_id == instructor.id,
            LessonBooking.status == LessonBookingStatus.COMPLETED,
            LessonBooking.start_time >= start_utc,
            LessonBooking.start_time < end_utc,
            LessonBooking.id.notin_(already_paid_subq),
        )
        .order_by(LessonBooking.start_time.asc())
        .with_for_update()
    ).all()

    total_minutes = 0
    gross = Decimal("0.00")
    lesson_items: list[PayrollLessonItem] = []

    for b in bookings:
        mins = int(round((b.end_time - b.start_time).total_seconds() / 60))
        total_minutes += mins
        if instructor.compensation_model == CompensationModel.HOURLY:
            amt = _q((Decimal(mins) / Decimal("60")) * instructor.compensation_rate)
        else:
            amt = _q(instructor.compensation_rate)
        gross += amt
        lesson_items.append(
            PayrollLessonItem(
                booking_id=b.id,
                duration_minutes=mins,
                amount=amt,
            )
        )

    gross = _q(gross)
    adj = _q(data.adjustments_amount)
    net = _q(gross + adj)
    if net < Decimal("0.00"):
        raise HTTPException(422, "Net payroll amount cannot be negative")

    total_hours = _q(Decimal(total_minutes) / Decimal("60"))

    payroll = InstructorPayroll(
        payroll_number=f"FG-PAY-{uuid4().hex[:10].upper()}",
        instructor_id=instructor.id,
        period_start=data.period_start,
        period_end=data.period_end,
        completed_lessons_count=len(bookings),
        total_teaching_minutes=total_minutes,
        total_teaching_hours=total_hours,
        compensation_model_snapshot=instructor.compensation_model.value,
        rate_snapshot=instructor.compensation_rate,
        gross_amount=gross,
        adjustments_amount=adj,
        adjustment_notes=data.adjustment_notes,
        net_amount=net,
        status=PayrollStatus.DRAFT,
        created_by_id=actor_user.id,
    )

    try:
        db.add(payroll)
        db.flush()

        for item in lesson_items:
            item.payroll_id = payroll.id
            db.add(item)

        record_audit(
            db,
            actor_user=actor_user,
            action="PAYROLL_GENERATED",
            entity_type="instructor_payroll",
            entity_id=payroll.id,
            new_values={
                "instructor_id": instructor.id,
                "lessons_count": len(bookings),
                "gross_amount": gross,
                "net_amount": net,
            },
        )
        db.commit()
        db.refresh(payroll)
        return serialize_payroll(db, payroll)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "Duplicate payroll period or lesson already included in another payroll"
        )


def adjust_payroll(
    db: Session, payroll_id: int, data: PayrollAdjustRequest, actor_user: User
) -> dict:
    payroll = db.scalar(
        select(InstructorPayroll)
        .where(InstructorPayroll.id == payroll_id)
        .with_for_update()
    )
    if not payroll:
        raise HTTPException(404, "Payroll record not found")
    if payroll.status in (PayrollStatus.PAID, PayrollStatus.CANCELLED):
        raise HTTPException(
            409, f"Cannot adjust payroll in {payroll.status.value} state"
        )

    new_adj = _q(data.adjustments_amount)
    new_net = _q(payroll.gross_amount + new_adj)
    if new_net < Decimal("0.00"):
        raise HTTPException(422, "Net payroll amount cannot be negative")

    prev_net = payroll.net_amount
    payroll.adjustments_amount = new_adj
    payroll.adjustment_notes = data.adjustment_notes.strip()
    payroll.net_amount = new_net

    record_audit(
        db,
        actor_user=actor_user,
        action="PAYROLL_ADJUSTED",
        entity_type="instructor_payroll",
        entity_id=payroll.id,
        previous_values={"net_amount": prev_net},
        new_values={
            "adjustments_amount": new_adj,
            "net_amount": new_net,
            "notes": payroll.adjustment_notes,
        },
    )
    db.commit()
    db.refresh(payroll)
    return serialize_payroll(db, payroll)


def pay_payroll(
    db: Session, payroll_id: int, data: PayrollPayRequest, actor_user: User
) -> dict:
    payroll = db.scalar(
        select(InstructorPayroll)
        .where(InstructorPayroll.id == payroll_id)
        .with_for_update()
    )
    if not payroll:
        raise HTTPException(404, "Payroll record not found")
    if payroll.status == PayrollStatus.PAID:
        raise HTTPException(409, "Payroll is already paid")
    if payroll.status == PayrollStatus.CANCELLED:
        raise HTTPException(409, "Cancelled payroll cannot be paid")

    payroll.status = PayrollStatus.PAID
    payroll.approved_by_id = actor_user.id
    payroll.paid_at = utc_now()
    payroll.payment_reference = data.payment_reference.strip()

    record_audit(
        db,
        actor_user=actor_user,
        action="PAYROLL_PAID",
        entity_type="instructor_payroll",
        entity_id=payroll.id,
        new_values={
            "net_amount": payroll.net_amount,
            "payment_reference": payroll.payment_reference,
        },
    )
    db.commit()
    db.refresh(payroll)
    return serialize_payroll(db, payroll)
