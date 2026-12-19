from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.dependencies import require_roles
from app.db.session import get_db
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
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_owner_dashboard(
        db, period=period, start_date=start_date, end_date=end_date
    )


@router.get("/instructors")
def instructor_metrics(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_instructor_analytics(db, start_date=start_date, end_date=end_date)


@router.get("/vehicles")
def vehicle_metrics(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return get_vehicle_analytics(db, start_date=start_date, end_date=end_date)


@router.get("/learners-progress")
def learner_progress_summary(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
    ),
):
    return get_learner_progress_analytics(db, page=page, page_size=page_size)
