from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_active_db, get_current_user, require_roles
from app.core.pagination import paginate_query
from app.modules.fleet.models import (
    MaintenanceStatus,
    TrafficFine,
    Vehicle,
    VehicleAvailabilityStatus,
    VehicleExpense,
    VehicleExpenseCategory,
    VehicleFuelLog,
    VehicleMaintenanceRecord,
)
from app.modules.fleet.schemas import (
    BreakdownReportRequest,
    BreakdownReportResponse,
    FuelLogCreate,
    FuelLogResponse,
    MaintenanceCompleteRequest,
    MaintenanceCreate,
    MaintenanceResponse,
    TrafficFineCreate,
    TrafficFineResponse,
    VehicleAvailabilityBlockCreate,
    VehicleAvailabilityBlockResponse,
    VehicleCreate,
    VehicleExpenseCreate,
    VehicleExpenseResponse,
    VehicleOperatingCostSummary,
    VehicleResponse,
    VehicleUpdate,
)
from app.modules.fleet.service import (
    add_vehicle_availability_block,
    calculate_vehicle_operating_costs,
    complete_maintenance_record,
    create_maintenance_record,
    create_vehicle,
    get_vehicle_expiry_alerts,
    log_vehicle_fuel,
    pay_traffic_fine,
    record_traffic_fine,
    record_vehicle_expense,
    report_vehicle_breakdown,
    update_vehicle,
)
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import VehicleCategory

router = APIRouter()

STAFF_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST)
OPS_ROLES = (UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.INSTRUCTOR)


@router.post(
    "/vehicles",
    response_model=VehicleResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_vehicle(
    data: VehicleCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return create_vehicle(db, data, current_user)


@router.get("/vehicles")
def list_vehicles(
    q: str | None = Query(default=None, max_length=100),
    vehicle_type: VehicleCategory | None = None,
    availability_status: VehicleAvailabilityStatus | None = None,
    active_only: bool = True,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Vehicle)
    if active_only:
        query = query.where(Vehicle.is_active.is_(True))
    if vehicle_type:
        query = query.where(Vehicle.vehicle_type == vehicle_type)
    if availability_status:
        query = query.where(Vehicle.availability_status == availability_status)
    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(
                Vehicle.registration_number.ilike(search),
                Vehicle.brand.ilike(search),
                Vehicle.model.ilike(search),
            )
        )
    query = query.order_by(Vehicle.registration_number.asc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [VehicleResponse.model_validate(i) for i in items],
    }


@router.get("/alerts/expiries")
def expiry_alerts(
    days_ahead: int = Query(default=30, ge=0, le=365),
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return get_vehicle_expiry_alerts(db, days_ahead=days_ahead)


@router.get("/operating-costs", response_model=VehicleOperatingCostSummary)
def fleet_operating_costs(
    vehicle_id: int | None = None,
    category: VehicleExpenseCategory | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    if start_date and end_date and end_date < start_date:
        raise HTTPException(422, "end_date must be on or after start_date")
    return calculate_vehicle_operating_costs(
        db,
        vehicle_id=vehicle_id,
        category=category,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/vehicles/{vehicle_id}", response_model=VehicleResponse)
def get_vehicle(
    vehicle_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(get_current_user),
):
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")
    return vehicle


@router.patch("/vehicles/{vehicle_id}", response_model=VehicleResponse)
def patch_vehicle(
    vehicle_id: int,
    data: VehicleUpdate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return update_vehicle(db, vehicle_id, data, current_user)


@router.post(
    "/vehicles/{vehicle_id}/availability-blocks",
    response_model=VehicleAvailabilityBlockResponse,
    status_code=201,
)
def block_vehicle_window(
    vehicle_id: int,
    data: VehicleAvailabilityBlockCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return add_vehicle_availability_block(db, vehicle_id, data, current_user)


@router.post(
    "/vehicles/{vehicle_id}/maintenance",
    response_model=MaintenanceResponse,
    status_code=201,
)
def schedule_maintenance(
    vehicle_id: int,
    data: MaintenanceCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return create_maintenance_record(db, vehicle_id, data, current_user)


@router.get("/vehicles/{vehicle_id}/maintenance", response_model=list[MaintenanceResponse])
def list_vehicle_maintenance(
    vehicle_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*OPS_ROLES)),
):
    return db.scalars(
        select(VehicleMaintenanceRecord)
        .where(VehicleMaintenanceRecord.vehicle_id == vehicle_id)
        .order_by(VehicleMaintenanceRecord.reported_at.desc())
    ).all()


@router.get("/maintenance", response_model=list[MaintenanceResponse])
def list_all_maintenance(
    vehicle_id: int | None = None,
    maintenance_status: MaintenanceStatus | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*OPS_ROLES)),
):
    query = select(VehicleMaintenanceRecord)
    if vehicle_id is not None:
        query = query.where(VehicleMaintenanceRecord.vehicle_id == vehicle_id)
    if maintenance_status is not None:
        query = query.where(VehicleMaintenanceRecord.status == maintenance_status)
    return db.scalars(
        query.order_by(VehicleMaintenanceRecord.reported_at.desc(), VehicleMaintenanceRecord.id.desc())
    ).all()


@router.post("/maintenance/{maintenance_id}/complete", response_model=MaintenanceResponse)
def complete_maintenance(
    maintenance_id: int,
    data: MaintenanceCompleteRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return complete_maintenance_record(db, maintenance_id, data, current_user)


@router.post("/vehicles/{vehicle_id}/breakdown", response_model=BreakdownReportResponse)
def trigger_breakdown(
    vehicle_id: int,
    data: BreakdownReportRequest,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*OPS_ROLES)),
):
    return report_vehicle_breakdown(db, vehicle_id, data, current_user)


@router.post(
    "/vehicles/{vehicle_id}/fuel",
    response_model=FuelLogResponse,
    status_code=201,
)
def add_fuel_log(
    vehicle_id: int,
    data: FuelLogCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*OPS_ROLES)),
):
    return log_vehicle_fuel(db, vehicle_id, data, current_user)


@router.get("/vehicles/{vehicle_id}/fuel", response_model=list[FuelLogResponse])
def list_fuel_logs(
    vehicle_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*OPS_ROLES)),
):
    return db.scalars(
        select(VehicleFuelLog)
        .where(VehicleFuelLog.vehicle_id == vehicle_id)
        .order_by(VehicleFuelLog.logged_at.desc())
    ).all()


@router.post(
    "/vehicles/{vehicle_id}/fines",
    response_model=TrafficFineResponse,
    status_code=201,
)
def add_traffic_fine(
    vehicle_id: int,
    data: TrafficFineCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_traffic_fine(db, vehicle_id, data, current_user)


@router.get("/fines", response_model=list[TrafficFineResponse])
def list_fines(
    vehicle_id: int | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    query = select(TrafficFine)
    if vehicle_id is not None:
        query = query.where(TrafficFine.vehicle_id == vehicle_id)
    return db.scalars(query.order_by(TrafficFine.violation_at.desc())).all()


@router.post("/fines/{fine_id}/pay", response_model=TrafficFineResponse)
def mark_fine_paid(
    fine_id: int,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return pay_traffic_fine(db, fine_id, current_user)


@router.post(
    "/vehicles/{vehicle_id}/expenses",
    response_model=VehicleExpenseResponse,
    status_code=201,
)
def add_vehicle_expense(
    vehicle_id: int,
    data: VehicleExpenseCreate,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    return record_vehicle_expense(db, vehicle_id, data, current_user)


@router.get("/expenses", response_model=list[VehicleExpenseResponse])
def list_expenses(
    vehicle_id: int | None = None,
    category: VehicleExpenseCategory | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    query = select(VehicleExpense)
    if vehicle_id is not None:
        query = query.where(VehicleExpense.vehicle_id == vehicle_id)
    if category is not None:
        query = query.where(VehicleExpense.category == category)
    if start_date is not None:
        query = query.where(VehicleExpense.incurred_on >= start_date)
    if end_date is not None:
        query = query.where(VehicleExpense.incurred_on <= end_date)
    return db.scalars(
        query.order_by(VehicleExpense.incurred_on.desc(), VehicleExpense.id.desc())
    ).all()


@router.get(
    "/vehicles/{vehicle_id}/operating-costs",
    response_model=VehicleOperatingCostSummary,
)
def single_vehicle_operating_costs(
    vehicle_id: int,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    if not db.get(Vehicle, vehicle_id):
        raise HTTPException(404, "Vehicle not found")
    return calculate_vehicle_operating_costs(
        db,
        vehicle_id=vehicle_id,
        start_date=start_date,
        end_date=end_date,
    )
