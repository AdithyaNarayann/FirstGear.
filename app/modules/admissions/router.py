from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.db.session import get_db
from app.core.dependencies import require_roles
from app.modules.identity.models import User, UserRole
from app.modules.admissions.models import Lead, LeadStatus
from app.modules.admissions.schemas import LeadCreate, LeadResponse, LeadStatusUpdate, LeadListResponse

from app.modules.admissions.models import (Lead, LeadStatus, VehicleInterest, EnquirySource)

router = APIRouter()


@router.post(
    "/",
    response_model=LeadResponse,
    status_code=status.HTTP_201_CREATED
)
def create_lead(
    data: LeadCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
    )
):
    name = data.full_name.strip()
    phone = data.phone.strip()

    active_statuses = [
        LeadStatus.NEW,
        LeadStatus.CONTACTED,
        LeadStatus.TRIAL_SCHEDULED,
        LeadStatus.TRIAL_COMPLETED
    ]

    duplicate = db.scalar(
        select(Lead).where(
            func.lower(Lead.full_name) == name.lower(),
            Lead.phone == phone,
            Lead.status.in_(active_statuses)
        )
    )

    if duplicate:
        raise HTTPException(
            status_code=409,
            detail="An active enquiry for this learner already exists"
        )

    lead = Lead(
        **data.model_dump(exclude={"full_name", "phone"}),
        full_name=name,
        phone=phone,
        created_by_id=current_user.id
    )

    db.add(lead)
    db.commit()
    db.refresh(lead)

    return lead

@router.get("/", response_model=LeadListResponse)
def list_leads(
    q: str | None = Query(default=None, max_length=100),
    lead_status: LeadStatus | None = None,
    vehicle_interest: VehicleInterest | None = None,
    source: EnquirySource | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles(
            UserRole.ADMIN,
            UserRole.RECEPTIONIST,
            UserRole.INSTRUCTOR
        )
    )
):
    filters = []

    if q and q.strip():
        search = f"%{q.strip()}%"

        filters.append(
            or_(
                Lead.full_name.ilike(search),
                Lead.phone.ilike(search),
                Lead.email.ilike(search)
            )
        )

    if lead_status:
        filters.append(Lead.status == lead_status)

    if vehicle_interest:
        filters.append(Lead.vehicle_interest == vehicle_interest)

    if source:
        filters.append(Lead.source == source)

    total = db.scalar(
        select(func.count(Lead.id)).where(*filters)
    )

    items = db.scalars(
        select(Lead)
        .where(*filters)
        .order_by(Lead.created_at.desc(), Lead.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "total": total or 0,
        "page": page,
        "page_size": page_size,
        "items": items
    }
    
@router.patch("/{lead_id}/status", response_model=LeadResponse)
def update_lead_status(
    lead_id: int,
    data: LeadStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECEPTIONIST)
    )
):
    lead = db.scalar(
        select(Lead)
        .where(Lead.id == lead_id)
        .with_for_update()
    )

    if not lead:
        raise HTTPException(status_code=404, detail="Enquiry not found")

    allowed_transitions = {
        LeadStatus.NEW: {LeadStatus.CONTACTED, LeadStatus.LOST},
        LeadStatus.CONTACTED: {
            LeadStatus.TRIAL_SCHEDULED,
            LeadStatus.LOST
        },
        LeadStatus.TRIAL_SCHEDULED: {
            LeadStatus.TRIAL_COMPLETED,
            LeadStatus.LOST
        },
        LeadStatus.TRIAL_COMPLETED: {LeadStatus.LOST},
    }

    if data.status not in allowed_transitions.get(lead.status, set()):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot change status from {lead.status.value} "
                   f"to {data.status.value}"
        )

    lead.status = data.status

    db.commit()
    db.refresh(lead)

    return lead