from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import enum

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.timezone import (
    business_today,
    local_date_range_to_utc,
    utc_now,
)
from app.modules.admissions.models import Lead, LeadStatus
from app.modules.courses.models import Enrollment, EnrollmentStatus
from app.modules.finance.models import (
    Invoice,
    InvoiceLineItem,
    InvoiceStatus,
    Payment,
    PaymentStatus,
    Refund,
    RevenueCategory,
)
from app.modules.fleet.models import (
    Vehicle,
    VehicleExpense,
    VehicleMaintenanceRecord,
)
from app.modules.instructors.models import Instructor
from app.modules.lessons.models import LessonEvaluation
from app.modules.licensing.models import RTOTestAttempt, RTOTestOutcome
from app.modules.payroll.models import InstructorPayroll, PayrollStatus
from app.modules.scheduling.models import LessonBooking, LessonBookingStatus
from app.modules.students.models import Student

TWO_PLACES = Decimal("0.01")


class ReportingPeriod(str, enum.Enum):
    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"
    CUSTOM = "custom"


def _q(v: Decimal | int | float) -> Decimal:
    return Decimal(str(v)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def resolve_reporting_dates(
    period: ReportingPeriod,
    start_date: date | None,
    end_date: date | None,
) -> tuple[date, date]:
    today = business_today()
    if period == ReportingPeriod.DAILY:
        return today, today
    if period == ReportingPeriod.WEEKLY:
        return today - timedelta(days=6), today
    if period == ReportingPeriod.MONTHLY:
        return today.replace(day=1), today
    # CUSTOM
    if start_date and end_date:
        if end_date < start_date:
            raise HTTPException(422, "end_date must be on or after start_date")
        return start_date, end_date
    if start_date:
        return start_date, today
    if end_date:
        return end_date - timedelta(days=29), end_date
    return today.replace(day=1), today


def get_owner_dashboard(
    db: Session,
    *,
    period: ReportingPeriod,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    s_date, e_date = resolve_reporting_dates(period, start_date, end_date)
    start_utc, end_utc = local_date_range_to_utc(s_date, e_date)
    now = utc_now()
    num_days = (e_date - s_date).days + 1
    operating_hours_per_day = Decimal(
        settings.OPERATING_END_HOUR - settings.OPERATING_START_HOUR
    )

    # 1. Enquiries
    total_enquiries = int(db.scalar(select(func.count(Lead.id))) or 0)
    new_enquiries, converted_in_period = db.execute(
        select(
            func.count(Lead.id),
            func.coalesce(
                func.sum(case((Lead.status == LeadStatus.CONVERTED, 1), else_=0)),
                0,
            ),
        ).where(Lead.created_at >= start_utc, Lead.created_at < end_utc)
    ).one()
    all_converted = int(
        db.scalar(
            select(func.count(Lead.id)).where(Lead.status == LeadStatus.CONVERTED)
        )
        or 0
    )
    overall_conv_rate = (
        round((all_converted / total_enquiries) * 100, 2)
        if total_enquiries > 0
        else 0.0
    )

    # 2. Students & Enrolments
    active_students = int(
        db.scalar(
            select(func.count(Student.id)).where(Student.is_active.is_(True))
        )
        or 0
    )
    active_enrolments = int(
        db.scalar(
            select(func.count(Enrollment.id)).where(
                Enrollment.status == EnrollmentStatus.ACTIVE
            )
        )
        or 0
    )
    completed_courses = int(
        db.scalar(
            select(func.count(Enrollment.id)).where(
                Enrollment.status == EnrollmentStatus.COMPLETED,
                Enrollment.completed_at >= start_utc,
                Enrollment.completed_at < end_utc,
            )
        )
        or 0
    )

    # 3. Lessons
    upcoming_lessons = int(
        db.scalar(
            select(func.count(LessonBooking.id)).where(
                LessonBooking.start_time >= now,
                LessonBooking.status.in_(
                    [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
                ),
            )
        )
        or 0
    )
    completed_lessons, cancelled_lessons, no_show_lessons, taught_minutes = (
        db.execute(
            select(
                func.coalesce(
                    func.sum(
                        case(
                            (
                                LessonBooking.status
                                == LessonBookingStatus.COMPLETED,
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                LessonBooking.status.in_(
                                    [
                                        LessonBookingStatus.CANCELLED_EARLY,
                                        LessonBookingStatus.CANCELLED_LATE,
                                    ]
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                LessonBooking.status == LessonBookingStatus.NO_SHOW,
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                LessonBooking.status
                                == LessonBookingStatus.COMPLETED,
                                func.extract(
                                    "epoch",
                                    LessonBooking.end_time
                                    - LessonBooking.start_time,
                                )
                                / 60,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ),
            ).where(
                LessonBooking.start_time >= start_utc,
                LessonBooking.start_time < end_utc,
            )
        ).one()
    )

    # 4. Financials (all SQL-aggregated)
    total_collected_period = _q(
        db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.status == PaymentStatus.CONFIRMED,
                Payment.paid_at >= start_utc,
                Payment.paid_at < end_utc,
            )
        )
        or 0
    )
    total_refunded_period = _q(
        db.scalar(
            select(func.coalesce(func.sum(Refund.amount), 0)).where(
                Refund.refunded_at >= start_utc,
                Refund.refunded_at < end_utc,
            )
        )
        or 0
    )
    net_collected_period = _q(total_collected_period - total_refunded_period)

    billed_sub_period, billed_tax_period, billed_govt_period, billed_total_period = db.execute(
        select(
            func.coalesce(func.sum(Invoice.subtotal_amount), 0),
            func.coalesce(func.sum(Invoice.tax_amount), 0),
            func.coalesce(func.sum(Invoice.govt_fee_amount), 0),
            func.coalesce(func.sum(Invoice.total_amount), 0),
        ).where(
            Invoice.status != InvoiceStatus.VOID,
            Invoice.issued_at >= start_utc,
            Invoice.issued_at < end_utc,
        )
    ).one()

    outstanding_total = _q(
        db.scalar(
            select(
                func.coalesce(
                    func.sum(
                        Invoice.total_amount
                        - (Invoice.paid_amount - Invoice.refunded_amount)
                    ),
                    0,
                )
            ).where(
                Invoice.status.in_(
                    [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID]
                )
            )
        )
        or 0
    )

    method_rows = db.execute(
        select(
            Payment.payment_method,
            func.coalesce(func.sum(Payment.amount), 0),
        )
        .where(
            Payment.status == PaymentStatus.CONFIRMED,
            Payment.paid_at >= start_utc,
            Payment.paid_at < end_utc,
        )
        .group_by(Payment.payment_method)
    ).all()
    revenue_by_payment_method = {m.value: _q(amt) for m, amt in method_rows}

    course_rev_rows = db.execute(
        select(
            Enrollment.course_code_snapshot,
            Enrollment.course_name_snapshot,
            func.coalesce(func.sum(Invoice.subtotal_amount), 0),
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.coalesce(
                func.sum(Invoice.paid_amount - Invoice.refunded_amount), 0
            ),
        )
        .join(Enrollment, Enrollment.id == Invoice.enrollment_id)
        .where(
            Invoice.status != InvoiceStatus.VOID,
            Invoice.extra_lesson_purchase_id.is_(None),
            Invoice.issued_at >= start_utc,
            Invoice.issued_at < end_utc,
        )
        .group_by(Enrollment.course_code_snapshot, Enrollment.course_name_snapshot)
    ).all()
    revenue_per_course = [
        {
            "course_code": code,
            "course_name": name,
            "billed_school_fee": _q(sub),
            "billed_total": _q(tot),
            "net_collected": _q(col),
        }
        for code, name, sub, tot, col in course_rev_rows
    ]

    cat_rows = db.execute(
        select(
            InvoiceLineItem.category,
            func.coalesce(func.sum(InvoiceLineItem.line_subtotal), 0),
        )
        .join(Invoice, Invoice.id == InvoiceLineItem.invoice_id)
        .where(
            Invoice.status != InvoiceStatus.VOID,
            Invoice.issued_at >= start_utc,
            Invoice.issued_at < end_utc,
        )
        .group_by(InvoiceLineItem.category)
    ).all()
    cat_map = {cat: _q(val) for cat, val in cat_rows}
    extra_lesson_revenue = cat_map.get(RevenueCategory.EXTRA_LESSON, Decimal("0.00"))
    licence_service_revenue = cat_map.get(
        RevenueCategory.LICENCE_SERVICE, Decimal("0.00")
    )
    refresher_lesson_revenue = cat_map.get(
        RevenueCategory.REFRESHER_LESSON, Decimal("0.00")
    )

    # 5. Costs & Operating Summary (never misrepresent revenue as profit)
    vehicle_operating_costs = _q(
        db.scalar(
            select(func.coalesce(func.sum(VehicleExpense.amount), 0)).where(
                VehicleExpense.incurred_on >= s_date,
                VehicleExpense.incurred_on <= e_date,
            )
        )
        or 0
    )
    instructor_payroll_costs = _q(
        db.scalar(
            select(func.coalesce(func.sum(InstructorPayroll.net_amount), 0)).where(
                InstructorPayroll.status != PayrollStatus.CANCELLED,
                InstructorPayroll.period_start <= e_date,
                InstructorPayroll.period_end >= s_date,
            )
        )
        or 0
    )
    total_tracked_costs = _q(vehicle_operating_costs + instructor_payroll_costs)
    school_service_billed = _q(billed_sub_period)
    estimated_operating_surplus = _q(school_service_billed - total_tracked_costs)

    # 6. RTO First-Attempt Pass Rate
    rto_total, rto_first_total, rto_first_passed = db.execute(
        select(
            func.count(RTOTestAttempt.id),
            func.coalesce(
                func.sum(
                    case((RTOTestAttempt.attempt_number == 1, 1), else_=0)
                ),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (
                            (RTOTestAttempt.attempt_number == 1)
                            & (RTOTestAttempt.outcome == RTOTestOutcome.PASSED),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ),
        ).where(
            RTOTestAttempt.outcome != RTOTestOutcome.SCHEDULED,
            RTOTestAttempt.outcome != RTOTestOutcome.CANCELLED,
        )
    ).one()
    first_pass_rate = (
        round((int(rto_first_passed) / int(rto_first_total)) * 100, 2)
        if int(rto_first_total or 0) > 0
        else 0.0
    )

    # 7. Utilisation & Breakdowns
    active_instructors_cnt = int(
        db.scalar(
            select(func.count(Instructor.id)).where(Instructor.is_active.is_(True))
        )
        or 0
    )
    active_vehicles_cnt = int(
        db.scalar(
            select(func.count(Vehicle.id)).where(Vehicle.is_active.is_(True))
        )
        or 0
    )
    total_taught_hours = _q(Decimal(str(taught_minutes or 0)) / Decimal("60"))

    # Assume standard 7-hour instructor shift per day vs 14-hour vehicle operating window
    inst_capacity_hours = Decimal(active_instructors_cnt * num_days * 7)
    veh_capacity_hours = (
        Decimal(active_vehicles_cnt * num_days) * operating_hours_per_day
    )
    inst_util_pct = (
        float(_q((total_taught_hours / inst_capacity_hours) * Decimal("100")))
        if inst_capacity_hours > 0
        else 0.0
    )
    veh_util_pct = (
        float(_q((total_taught_hours / veh_capacity_hours) * Decimal("100")))
        if veh_capacity_hours > 0
        else 0.0
    )
    breakdowns_in_period = int(
        db.scalar(
            select(func.count(VehicleMaintenanceRecord.id)).where(
                VehicleMaintenanceRecord.is_breakdown.is_(True),
                VehicleMaintenanceRecord.reported_at >= start_utc,
                VehicleMaintenanceRecord.reported_at < end_utc,
            )
        )
        or 0
    )

    return {
        "period": period.value,
        "start_date": s_date,
        "end_date": e_date,
        "enquiries": {
            "total_enquiries": total_enquiries,
            "new_enquiries_in_period": int(new_enquiries or 0),
            "converted_in_period": int(converted_in_period or 0),
            "total_converted_all_time": all_converted,
            "conversion_rate_percent": overall_conv_rate,
        },
        "learners_and_enrolments": {
            "active_students": active_students,
            "active_enrolments": active_enrolments,
            "completed_courses_in_period": completed_courses,
        },
        "lessons": {
            "upcoming_lessons": upcoming_lessons,
            "completed_lessons_in_period": int(completed_lessons or 0),
            "cancelled_lessons_in_period": int(cancelled_lessons or 0),
            "no_show_lessons_in_period": int(no_show_lessons or 0),
            "total_teaching_hours_in_period": total_taught_hours,
        },
        "utilisation": {
            "active_instructors": active_instructors_cnt,
            "instructor_utilisation_percent": inst_util_pct,
            "active_vehicles": active_vehicles_cnt,
            "vehicle_utilisation_percent": veh_util_pct,
            "vehicle_breakdowns_in_period": breakdowns_in_period,
        },
        "financials": {
            "billed_school_service_fees": _q(billed_sub_period),
            "billed_gst_tax": _q(billed_tax_period),
            "billed_govt_rto_fees": _q(billed_govt_period),
            "total_billed": _q(billed_total_period),
            "payments_collected_in_period": total_collected_period,
            "refunds_in_period": total_refunded_period,
            "net_cash_collected_in_period": net_collected_period,
            "outstanding_receivables_total": outstanding_total,
            "extra_lesson_revenue_billed": extra_lesson_revenue,
            "licence_service_revenue_billed": licence_service_revenue,
            "refresher_lesson_revenue_billed": refresher_lesson_revenue,
            "revenue_per_course": revenue_per_course,
            "revenue_by_payment_method": revenue_by_payment_method,
        },
        "costs_and_margin": {
            "vehicle_operating_costs": vehicle_operating_costs,
            "instructor_payroll_costs": instructor_payroll_costs,
            "total_tracked_operating_costs": total_tracked_costs,
            "billed_school_fees_excl_gst_and_govt": school_service_billed,
            "estimated_operating_margin_on_tracked_costs": estimated_operating_surplus,
            "accounting_note": (
                "Operating margin compares billed school service fees (excluding GST and "
                "pass-through government RTO fees) against tracked vehicle expenses and "
                "instructor payroll; unrecorded fixed overheads (rent, office salaries) are excluded."
            ),
        },
        "licensing": {
            "total_completed_rto_tests": int(rto_total or 0),
            "first_attempt_total": int(rto_first_total or 0),
            "first_attempt_passed": int(rto_first_passed or 0),
            "first_attempt_pass_rate_percent": first_pass_rate,
        },
    }


def get_instructor_analytics(
    db: Session, *, start_date: date | None, end_date: date | None
) -> list[dict]:
    s_date, e_date = resolve_reporting_dates(
        ReportingPeriod.CUSTOM if (start_date or end_date) else ReportingPeriod.MONTHLY,
        start_date,
        end_date,
    )
    start_utc, end_utc = local_date_range_to_utc(s_date, e_date)

    rows = db.execute(
        select(
            Instructor.id,
            Instructor.employee_code,
            Instructor.full_name,
            func.count(LessonBooking.id),
            func.coalesce(
                func.sum(
                    func.extract(
                        "epoch",
                        LessonBooking.end_time - LessonBooking.start_time,
                    )
                    / 60
                ),
                0,
            ),
        )
        .outerjoin(
            LessonBooking,
            (LessonBooking.instructor_id == Instructor.id)
            & (LessonBooking.status == LessonBookingStatus.COMPLETED)
            & (LessonBooking.start_time >= start_utc)
            & (LessonBooking.start_time < end_utc),
        )
        .group_by(Instructor.id, Instructor.employee_code, Instructor.full_name)
        .order_by(Instructor.full_name.asc())
    ).all()

    return [
        {
            "instructor_id": iid,
            "employee_code": code,
            "full_name": name,
            "completed_lessons": int(cnt or 0),
            "teaching_hours": _q(Decimal(str(mins or 0)) / Decimal("60")),
        }
        for iid, code, name, cnt, mins in rows
    ]


def get_vehicle_analytics(
    db: Session, *, start_date: date | None, end_date: date | None
) -> list[dict]:
    s_date, e_date = resolve_reporting_dates(
        ReportingPeriod.CUSTOM if (start_date or end_date) else ReportingPeriod.MONTHLY,
        start_date,
        end_date,
    )
    start_utc, end_utc = local_date_range_to_utc(s_date, e_date)

    lesson_subq = (
        select(
            LessonBooking.vehicle_id.label("vehicle_id"),
            func.count(LessonBooking.id).label("lessons_count"),
        )
        .where(
            LessonBooking.status == LessonBookingStatus.COMPLETED,
            LessonBooking.start_time >= start_utc,
            LessonBooking.start_time < end_utc,
        )
        .group_by(LessonBooking.vehicle_id)
        .subquery()
    )
    exp_subq = (
        select(
            VehicleExpense.vehicle_id.label("vehicle_id"),
            func.coalesce(func.sum(VehicleExpense.amount), 0).label("total_cost"),
        )
        .where(
            VehicleExpense.incurred_on >= s_date,
            VehicleExpense.incurred_on <= e_date,
        )
        .group_by(VehicleExpense.vehicle_id)
        .subquery()
    )
    brk_subq = (
        select(
            VehicleMaintenanceRecord.vehicle_id.label("vehicle_id"),
            func.count(VehicleMaintenanceRecord.id).label("breakdowns"),
        )
        .where(
            VehicleMaintenanceRecord.is_breakdown.is_(True),
            VehicleMaintenanceRecord.reported_at >= start_utc,
            VehicleMaintenanceRecord.reported_at < end_utc,
        )
        .group_by(VehicleMaintenanceRecord.vehicle_id)
        .subquery()
    )

    rows = db.execute(
        select(
            Vehicle.id,
            Vehicle.registration_number,
            Vehicle.vehicle_type,
            Vehicle.availability_status,
            func.coalesce(lesson_subq.c.lessons_count, 0),
            func.coalesce(exp_subq.c.total_cost, 0),
            func.coalesce(brk_subq.c.breakdowns, 0),
        )
        .outerjoin(lesson_subq, lesson_subq.c.vehicle_id == Vehicle.id)
        .outerjoin(exp_subq, exp_subq.c.vehicle_id == Vehicle.id)
        .outerjoin(brk_subq, brk_subq.c.vehicle_id == Vehicle.id)
        .order_by(Vehicle.registration_number.asc())
    ).all()

    return [
        {
            "vehicle_id": vid,
            "registration_number": reg,
            "vehicle_type": vtype.value,
            "availability_status": astat.value,
            "completed_lessons": int(lcnt),
            "operating_cost": _q(cost),
            "breakdown_count": int(brk),
        }
        for vid, reg, vtype, astat, lcnt, cost, brk in rows
    ]


def get_learner_progress_analytics(
    db: Session, *, page: int, page_size: int
) -> dict:
    total = int(db.scalar(select(func.count(Student.id))) or 0)
    rows = db.execute(
        select(
            Student.id,
            Student.full_name,
            func.count(LessonEvaluation.id),
            func.avg(LessonEvaluation.overall_rating),
        )
        .outerjoin(LessonEvaluation, LessonEvaluation.student_id == Student.id)
        .group_by(Student.id, Student.full_name)
        .order_by(Student.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "student_id": sid,
                "full_name": name,
                "completed_evaluations": int(cnt or 0),
                "average_rating": (
                    round(float(avg_r), 2) if avg_r is not None else None
                ),
            }
            for sid, name, cnt, avg_r in rows
        ],
    }
