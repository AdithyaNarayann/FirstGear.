from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, require_roles
from app.core.pagination import paginate_query
from app.modules.admissions.models import (
    EnquirySource,
    Lead,
    LeadFollowUp,
    LeadStatus,
    VehicleInterest,
)
from app.modules.admissions.schemas import (
    EnquiryMetricsResponse,
    LeadCreate,
    LeadFollowUpCreate,
    LeadFollowUpResponse,
    LeadListResponse,
    LeadResponse,
    LeadStatusUpdate,
    LeadUpdate,
    TrialResultRequest,
    TrialScheduleRequest,
)
from app.modules.admissions.schemas_conversion import StudentConversionRequest
from app.modules.admissions.service import (
    add_lead_follow_up,
    convert_lead_to_student,
    create_lead_record,
    record_trial_result_for_lead,
    update_lead_record,
)
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.students.schemas import StudentResponse

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)


@router.post("/", response_model=LeadResponse, status_code=status.HTTP_201_CREATED)
def create_lead(
    data: LeadCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_lead_record(db, data, current_user)


@router.get("/metrics", response_model=EnquiryMetricsResponse)
def get_enquiry_metrics(
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    total = int(db.scalar(select(func.count(Lead.id))) or 0)
    status_rows = db.execute(
        select(Lead.status, func.count(Lead.id)).group_by(Lead.status)
    ).all()
    source_rows = db.execute(
        select(Lead.source, func.count(Lead.id)).group_by(Lead.source)
    ).all()

    by_status = {s.value: int(c) for s, c in status_rows}
    by_source = {s.value: int(c) for s, c in source_rows}
    converted = by_status.get(LeadStatus.CONVERTED.value, 0)
    rate = round((converted / total) * 100, 2) if total > 0 else 0.0

    return EnquiryMetricsResponse(
        total_enquiries=total,
        by_status=by_status,
        by_source=by_source,
        converted_count=converted,
        conversion_rate_percent=rate,
    )


@router.get("/", response_model=LeadListResponse)
def list_leads(
    q: str | None = Query(default=None, max_length=100),
    lead_status: LeadStatus | None = None,
    vehicle_interest: VehicleInterest | None = None,
    source: EnquirySource | None = None,
    assigned_staff_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    query = select(Lead)

    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(
                Lead.full_name.ilike(search),
                Lead.phone.ilike(search),
                Lead.email.ilike(search),
            )
        )
    if lead_status:
        query = query.where(Lead.status == lead_status)
    if vehicle_interest:
        query = query.where(Lead.vehicle_interest == vehicle_interest)
    if source:
        query = query.where(Lead.source == source)
    if assigned_staff_id is not None:
        query = query.where(Lead.assigned_staff_id == assigned_staff_id)

    query = query.order_by(Lead.created_at.desc(), Lead.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": items,
    }


@router.get("/{lead_id}", response_model=LeadResponse)
def get_lead(
    lead_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    lead = db.get(Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Enquiry not found")
    return lead


@router.patch("/{lead_id}", response_model=LeadResponse)
def update_lead(
    lead_id: int,
    data: LeadUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return update_lead_record(db, lead_id, data, current_user)


@router.patch("/{lead_id}/status", response_model=LeadResponse)
def update_lead_status(
    lead_id: int,
    data: LeadStatusUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    lead = db.scalar(select(Lead).where(Lead.id == lead_id).with_for_update())
    if not lead:
        raise HTTPException(404, "Enquiry not found")

    allowed_transitions = {
        LeadStatus.NEW: {
            LeadStatus.CONTACTED,
            LeadStatus.TRIAL_SCHEDULED,
            LeadStatus.LOST,
        },
        LeadStatus.CONTACTED: {
            LeadStatus.TRIAL_SCHEDULED,
            LeadStatus.LOST,
        },
        LeadStatus.TRIAL_SCHEDULED: {
            LeadStatus.TRIAL_COMPLETED,
            LeadStatus.LOST,
        },
        LeadStatus.TRIAL_COMPLETED: {LeadStatus.LOST},
    }

    if data.status not in allowed_transitions.get(lead.status, set()):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Cannot change status from {lead.status.value} "
                f"to {data.status.value}"
            ),
        )

    prev = lead.status
    lead.status = data.status
    record_audit(
        db,
        actor_user=current_user,
        action="LEAD_STATUS_UPDATED",
        entity_type="lead",
        entity_id=lead.id,
        previous_values={"status": prev.value},
        new_values={"status": data.status.value},
    )
    db.commit()
    db.refresh(lead)
    return lead


@router.post(
    "/{lead_id}/follow-ups",
    response_model=LeadFollowUpResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_follow_up(
    lead_id: int,
    data: LeadFollowUpCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return add_lead_follow_up(db, lead_id, data, current_user)


@router.get("/{lead_id}/follow-ups", response_model=list[LeadFollowUpResponse])
def list_follow_ups(
    lead_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    lead = db.get(Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Enquiry not found")
    return db.scalars(
        select(LeadFollowUp)
        .where(LeadFollowUp.lead_id == lead_id)
        .order_by(LeadFollowUp.created_at.desc())
    ).all()


@router.get("/{lead_id}/trial-bookings")
def list_trial_bookings_for_lead(
    lead_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)
    ),
):
    from app.modules.scheduling.models import LessonBooking
    from app.modules.scheduling.service import serialize_bookings_batch

    lead = db.get(Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Enquiry not found")
    rows = list(
        db.scalars(
            select(LessonBooking)
            .where(LessonBooking.lead_id == lead_id, LessonBooking.is_trial.is_(True))
            .order_by(LessonBooking.start_time.desc(), LessonBooking.id.desc())
        ).all()
    )
    return serialize_bookings_batch(db, rows)


@router.post("/{lead_id}/trial-lesson", status_code=status.HTTP_201_CREATED)
def schedule_trial_lesson(
    lead_id: int,
    data: TrialScheduleRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    from app.modules.scheduling.schemas import BookingResponse
    from app.modules.scheduling.service import create_trial_lesson_booking

    booking = create_trial_lesson_booking(
        db,
        lead_id=lead_id,
        data=data,
        actor_user=current_user,
    )
    return BookingResponse.model_validate(booking)


@router.post("/{lead_id}/trial-result", response_model=LeadResponse)
def submit_trial_result(
    lead_id: int,
    data: TrialResultRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_trial_result_for_lead(db, lead_id, data, current_user)


@router.post("/{lead_id}/convert", response_model=StudentResponse, status_code=201)
def convert_enquiry(
    lead_id: int,
    data: StudentConversionRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return convert_lead_to_student(db, lead_id, data, actor_user=current_user)
