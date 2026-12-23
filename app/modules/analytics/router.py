from datetime import date
import csv
import io

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, require_roles
from app.modules.analytics.service import (
    ReportingPeriod,
    get_instructor_analytics,
    get_learner_progress_analytics,
    get_owner_dashboard,
    get_vehicle_analytics,
)
from app.modules.identity.models import User, UserRole

router = APIRouter()


@router.get("/dashboard")
def owner_dashboard(
    period: ReportingPeriod = ReportingPeriod.MONTHLY,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_owner_dashboard(
        db, period=period, start_date=start_date, end_date=end_date
    )


@router.get("/instructors")
def instructor_metrics(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_instructor_analytics(db, start_date=start_date, end_date=end_date)


@router.get("/vehicles")
def vehicle_metrics(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_vehicle_analytics(db, start_date=start_date, end_date=end_date)


@router.get("/learners-progress")
def learner_progress_summary(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
    ),
):
    return get_learner_progress_analytics(db, page=page, page_size=page_size)


@router.get("/export")
def export_analytics_report(
    period: ReportingPeriod = ReportingPeriod.MONTHLY,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    dash = get_owner_dashboard(
        db, period=period, start_date=start_date, end_date=end_date
    )
    start_d = (
        dash["start_date"]
        if isinstance(dash["start_date"], date)
        else date.fromisoformat(str(dash["start_date"]))
    )
    end_d = (
        dash["end_date"]
        if isinstance(dash["end_date"], date)
        else date.fromisoformat(str(dash["end_date"]))
    )
    insts = get_instructor_analytics(db, start_date=start_d, end_date=end_d)
    vehicles = get_vehicle_analytics(db, start_date=start_d, end_date=end_d)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "FirstGear Owner Analytics Report",
            dash["period"],
            start_d.isoformat(),
            end_d.isoformat(),
        ]
    )
    writer.writerow([])
    writer.writerow(["Section", "Metric", "Value"])
    for section_label, key in [
        ("Enquiries", "enquiries"),
        ("Learners & Enrolments", "learners_and_enrolments"),
        ("Lessons", "lessons"),
        ("Utilisation", "utilisation"),
        ("Financials", "financials"),
        ("Costs & Operating Summary", "costs_and_margin"),
        ("Licensing", "licensing"),
    ]:
        for k, v in dash.get(key, {}).items():
            if not isinstance(v, (list, dict)):
                writer.writerow([section_label, k, v])

    writer.writerow([])
    writer.writerow(
        [
            "Course Revenue",
            "Course Code",
            "Course Name",
            "Billed School Fee (INR)",
            "Billed Total (INR)",
            "Net Collected (INR)",
        ]
    )
    for row in dash.get("financials", {}).get("revenue_per_course", []):
        writer.writerow(
            [
                "Course Revenue",
                row.get("course_code"),
                row.get("course_name"),
                row.get("billed_school_fee"),
                row.get("billed_total"),
                row.get("net_collected"),
            ]
        )

    writer.writerow([])
    writer.writerow(["Payment Method", "Net Collected (INR)"])
    for method, amt in (
        dash.get("financials", {}).get("revenue_by_payment_method", {}).items()
    ):
        writer.writerow([method, amt])

    writer.writerow([])
    writer.writerow(["Employee Code", "Instructor", "Completed Lessons", "Teaching Hours"])
    for ins in insts:
        writer.writerow(
            [
                ins["employee_code"],
                ins["full_name"],
                ins["completed_lessons"],
                ins["teaching_hours"],
            ]
        )

    writer.writerow([])
    writer.writerow(
        [
            "Vehicle",
            "Type",
            "Status",
            "Completed Lessons",
            "Operating Cost (INR)",
            "Breakdowns",
        ]
    )
    for v in vehicles:
        writer.writerow(
            [
                v["registration_number"],
                v["vehicle_type"],
                v["availability_status"],
                v["completed_lessons"],
                v["operating_cost"],
                v["breakdown_count"],
            ]
        )

    buf.seek(0)
    filename = f"firstgear_analytics_{start_d.isoformat()}_to_{end_d.isoformat()}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
