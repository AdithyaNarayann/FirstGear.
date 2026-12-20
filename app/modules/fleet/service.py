from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.timezone import business_today, ensure_utc, to_business_tz, utc_now
from app.modules.audit.service import record_audit
from app.modules.fleet.models import (
    FineStatus,
    MaintenanceStatus,
    MaintenanceType,
    TrafficFine,
    Vehicle,
    VehicleAvailabilityBlock,
    VehicleAvailabilityStatus,
    VehicleExpense,
    VehicleExpenseCategory,
    VehicleFuelLog,
    VehicleMaintenanceRecord,
)
from app.modules.fleet.schemas import (
    BreakdownReportRequest,
    FuelLogCreate,
    MaintenanceCompleteRequest,
    MaintenanceCreate,
    TrafficFineCreate,
    VehicleAvailabilityBlockCreate,
    VehicleCreate,
    VehicleExpenseCreate,
    VehicleUpdate,
)
from app.modules.identity.models import User


def create_vehicle(db: Session, data: VehicleCreate, actor_user: User) -> Vehicle:
    reg = data.registration_number.strip().upper().replace(" ", "")
    existing = db.scalar(
        select(Vehicle).where(Vehicle.registration_number == reg)
    )
    if existing:
        raise HTTPException(409, "Vehicle registration number already exists")

    vehicle = Vehicle(
        **data.model_dump(exclude={"registration_number"}),
        registration_number=reg,
    )
    try:
        db.add(vehicle)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="VEHICLE_CREATED",
            entity_type="vehicle",
            entity_id=vehicle.id,
            new_values={
                "registration_number": vehicle.registration_number,
                "vehicle_type": vehicle.vehicle_type.value,
            },
        )
        db.commit()
        db.refresh(vehicle)
        return vehicle
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Vehicle registration number already exists")


def update_vehicle(
    db: Session, vehicle_id: int, data: VehicleUpdate, actor_user: User
) -> Vehicle:
    vehicle = db.scalar(
        select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update()
    )
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    updates = data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(400, "No fields provided")

    previous = {k: getattr(vehicle, k) for k in updates}
    for k, v in updates.items():
        setattr(vehicle, k, v)

    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_UPDATED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        previous_values=previous,
        new_values=updates,
    )
    db.commit()
    db.refresh(vehicle)
    return vehicle


def add_vehicle_availability_block(
    db: Session,
    vehicle_id: int,
    data: VehicleAvailabilityBlockCreate,
    actor_user: User,
) -> VehicleAvailabilityBlock:
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    start_utc = ensure_utc(data.start_time, "start_time")
    end_utc = ensure_utc(data.end_time, "end_time")

    block = VehicleAvailabilityBlock(
        vehicle_id=vehicle.id,
        start_time=start_utc,
        end_time=end_utc,
        reason=data.reason.strip(),
        created_by_id=actor_user.id,
    )
    db.add(block)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_AVAILABILITY_BLOCK_ADDED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        new_values={"start_time": start_utc, "end_time": end_utc, "reason": block.reason},
    )
    db.commit()
    db.refresh(block)
    return block


def create_maintenance_record(
    db: Session,
    vehicle_id: int,
    data: MaintenanceCreate,
    actor_user: User,
) -> VehicleMaintenanceRecord:
    vehicle = db.scalar(
        select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update()
    )
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    now = utc_now()
    is_breakdown = data.maintenance_type == MaintenanceType.BREAKDOWN
    has_future_window = (
        data.scheduled_start_at is not None and data.scheduled_end_at is not None
    )
    sched_start = (
        ensure_utc(data.scheduled_start_at, "scheduled_start_at")
        if data.scheduled_start_at
        else None
    )
    sched_end = (
        ensure_utc(data.scheduled_end_at, "scheduled_end_at")
        if data.scheduled_end_at
        else None
    )

    mark_active_now = data.mark_vehicle_in_maintenance and (
        not has_future_window or sched_start <= now
    )
    status = (
        MaintenanceStatus.IN_PROGRESS
        if mark_active_now
        else MaintenanceStatus.SCHEDULED
    )

    if mark_active_now:
        vehicle.availability_status = (
            VehicleAvailabilityStatus.BREAKDOWN
            if is_breakdown
            else VehicleAvailabilityStatus.IN_MAINTENANCE
        )
    if data.odometer_km is not None and data.odometer_km > vehicle.odometer_km:
        vehicle.odometer_km = data.odometer_km

    avail_block = None
    affected_ids: list[int] = []
    if has_future_window and sched_start and sched_end:
        avail_block = VehicleAvailabilityBlock(
            vehicle_id=vehicle.id,
            start_time=sched_start,
            end_time=sched_end,
            reason=f"{data.maintenance_type.value}: {data.description.strip()[:180]}",
            created_by_id=actor_user.id,
        )
        db.add(avail_block)
        db.flush()

        from app.modules.notifications.service import enqueue_notification
        from app.modules.scheduling.models import LessonBooking, LessonBookingStatus
        from app.modules.students.models import Student

        conflicting = db.scalars(
            select(LessonBooking)
            .where(
                LessonBooking.vehicle_id == vehicle.id,
                LessonBooking.status.in_(
                    [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
                ),
                LessonBooking.effective_start_time < sched_end,
                LessonBooking.end_time > sched_start,
            )
            .with_for_update()
        ).all()
        for b in conflicting:
            b.needs_reassignment = True
            affected_ids.append(b.id)
            stu = db.get(Student, b.student_id) if b.student_id else None
            if stu:
                enqueue_notification(
                    db,
                    event_type="vehicle_maintenance_conflict",
                    recipient_user_id=stu.user_id,
                    recipient_address=stu.email or stu.phone,
                    subject=f"Vehicle maintenance affects lesson {b.booking_number}",
                    body=(
                        f"Vehicle {vehicle.registration_number} is scheduled for maintenance "
                        f"during your lesson {b.booking_number}. Reception will reassign a vehicle or slot."
                    ),
                    payload={"booking_id": b.id, "vehicle_id": vehicle.id},
                    idempotency_key=f"maint_conflict:{avail_block.id}:{b.id}",
                )

    record = VehicleMaintenanceRecord(
        vehicle_id=vehicle.id,
        maintenance_type=data.maintenance_type,
        status=status,
        is_breakdown=is_breakdown,
        reported_at=now,
        scheduled_start_at=sched_start,
        scheduled_end_at=sched_end,
        started_at=now if status == MaintenanceStatus.IN_PROGRESS else None,
        odometer_km=data.odometer_km,
        estimated_cost=data.estimated_cost.quantize(Decimal("0.01")),
        cost=data.cost.quantize(Decimal("0.01")),
        vendor_name=data.vendor_name.strip() if data.vendor_name else None,
        description=data.description.strip(),
        availability_block_id=avail_block.id if avail_block else None,
        reported_by_id=actor_user.id,
    )
    db.add(record)
    db.flush()

    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_MAINTENANCE_CREATED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        new_values={
            "maintenance_id": record.id,
            "type": record.maintenance_type.value,
            "availability_status": vehicle.availability_status.value,
            "affected_booking_ids": affected_ids,
        },
    )
    db.commit()
    db.refresh(record)
    record.affected_booking_ids = affected_ids
    return record


def complete_maintenance_record(
    db: Session,
    maintenance_id: int,
    data: MaintenanceCompleteRequest,
    actor_user: User,
) -> VehicleMaintenanceRecord:
    record = db.scalar(
        select(VehicleMaintenanceRecord)
        .where(VehicleMaintenanceRecord.id == maintenance_id)
        .with_for_update()
    )
    if not record:
        raise HTTPException(404, "Maintenance record not found")
    if record.status == MaintenanceStatus.COMPLETED:
        raise HTTPException(409, "Maintenance record is already completed")

    if data.receipt_document_id is not None:
        from app.modules.documents.models import Document

        receipt_doc = db.get(Document, data.receipt_document_id)
        if not receipt_doc:
            raise HTTPException(404, "Receipt document not found")
        record.receipt_document_id = receipt_doc.id

    vehicle = db.scalar(
        select(Vehicle).where(Vehicle.id == record.vehicle_id).with_for_update()
    )

    now = utc_now()
    record.status = MaintenanceStatus.COMPLETED
    record.completed_at = now
    if data.cost is not None:
        record.cost = data.cost.quantize(Decimal("0.01"))
    if data.odometer_km is not None:
        record.odometer_km = data.odometer_km
        if vehicle and data.odometer_km > vehicle.odometer_km:
            vehicle.odometer_km = data.odometer_km
    if data.vendor_name is not None:
        record.vendor_name = data.vendor_name.strip() if data.vendor_name else None
    if data.notes:
        clean_notes = data.notes.strip()
        record.completion_notes = clean_notes
        record.description = f"{record.description}\nCompletion notes: {clean_notes}"

    if record.availability_block_id is not None:
        block = db.get(VehicleAvailabilityBlock, record.availability_block_id)
        if block:
            if block.start_time >= now:
                db.delete(block)
                record.availability_block_id = None
            elif block.end_time > now:
                block.end_time = now

    if vehicle:
        if data.next_service_due_date is not None:
            vehicle.service_due_date = data.next_service_due_date
        if data.next_service_due_odometer_km is not None:
            vehicle.service_due_odometer_km = data.next_service_due_odometer_km
        if data.mark_vehicle_available:
            vehicle.availability_status = VehicleAvailabilityStatus.AVAILABLE

    if record.cost > Decimal("0.00"):
        expense_cat = (
            VehicleExpenseCategory.SERVICING
            if record.maintenance_type == MaintenanceType.ROUTINE_SERVICE
            else (
                VehicleExpenseCategory.REPAIR
                if record.maintenance_type in (MaintenanceType.REPAIR, MaintenanceType.BREAKDOWN)
                else VehicleExpenseCategory.MAINTENANCE
            )
        )
        existing_exp = db.scalar(
            select(VehicleExpense).where(
                VehicleExpense.maintenance_record_id == record.id
            )
        )
        if not existing_exp:
            db.add(
                VehicleExpense(
                    vehicle_id=record.vehicle_id,
                    category=expense_cat,
                    amount=record.cost,
                    incurred_on=to_business_tz(now).date(),
                    description=f"Maintenance #{record.id}: {record.description[:200]}",
                    vendor_name=record.vendor_name,
                    maintenance_record_id=record.id,
                    recorded_by_id=actor_user.id,
                )
            )

    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_MAINTENANCE_COMPLETED",
        entity_type="vehicle",
        entity_id=record.vehicle_id,
        new_values={"maintenance_id": record.id, "cost": record.cost},
    )
    db.commit()
    db.refresh(record)
    return record


def report_vehicle_breakdown(
    db: Session,
    vehicle_id: int,
    data: BreakdownReportRequest,
    actor_user: User,
) -> dict:
    from app.modules.instructors.models import Instructor
    from app.modules.notifications.service import enqueue_notification
    from app.modules.scheduling.models import (
        LessonBooking,
        LessonBookingEvent,
        LessonBookingStatus,
    )
    from app.modules.scheduling.service import find_available_vehicle_for_slot
    from app.modules.students.models import Student

    vehicle = db.scalar(
        select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update()
    )
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    now = utc_now()
    vehicle.availability_status = VehicleAvailabilityStatus.BREAKDOWN
    if data.odometer_km is not None and data.odometer_km > vehicle.odometer_km:
        vehicle.odometer_km = data.odometer_km

    maintenance = VehicleMaintenanceRecord(
        vehicle_id=vehicle.id,
        maintenance_type=MaintenanceType.BREAKDOWN,
        status=MaintenanceStatus.IN_PROGRESS,
        is_breakdown=True,
        reported_at=now,
        started_at=now,
        odometer_km=data.odometer_km,
        cost=Decimal("0.00"),
        description=data.description.strip(),
        reported_by_id=actor_user.id,
    )
    db.add(maintenance)
    db.flush()

    affected = db.scalars(
        select(LessonBooking)
        .where(
            LessonBooking.vehicle_id == vehicle.id,
            LessonBooking.end_time > now,
            LessonBooking.status.in_(
                [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
            ),
        )
        .order_by(LessonBooking.start_time.asc())
        .with_for_update()
    ).all()

    reassigned_ids: list[int] = []
    unassigned_ids: list[int] = []

    for booking in affected:
        student = db.get(Student, booking.student_id) if booking.student_id else None
        instructor = (
            db.get(Instructor, booking.instructor_id)
            if booking.instructor_id
            else None
        )
        student_recipient = (student.email or student.phone) if student else "ops@firstgear.com"

        replacement = None
        if data.auto_reassign_upcoming:
            replacement = find_available_vehicle_for_slot(
                db,
                vehicle_type=vehicle.vehicle_type,
                start_time=booking.effective_start_time,
                end_time=booking.end_time,
                exclude_vehicle_id=vehicle.id,
                exclude_booking_id=booking.id,
            )

        if replacement:
            prev_vid = booking.vehicle_id
            booking.vehicle_id = replacement.id
            booking.needs_reassignment = False
            db.add(
                LessonBookingEvent(
                    booking_id=booking.id,
                    event_type="vehicle_reassigned_breakdown",
                    actor_user_id=actor_user.id,
                    previous_vehicle_id=prev_vid,
                    new_vehicle_id=replacement.id,
                    notes=f"Breakdown on vehicle {vehicle.registration_number}; reassigned to {replacement.registration_number}",
                )
            )
            reassigned_ids.append(booking.id)
            enqueue_notification(
                db,
                event_type="vehicle_breakdown_reassigned",
                recipient_user_id=student.user_id if student else None,
                recipient_address=student_recipient,
                subject=f"Vehicle updated for lesson {booking.booking_number}",
                body=(
                    f"Your lesson {booking.booking_number} has been reassigned to vehicle "
                    f"{replacement.registration_number} due to a breakdown."
                ),
                payload={"booking_id": booking.id, "new_vehicle_id": replacement.id},
                idempotency_key=f"breakdown:{maintenance.id}:booking:{booking.id}:reassigned",
            )
            if instructor and (instructor.email or instructor.phone):
                enqueue_notification(
                    db,
                    event_type="vehicle_breakdown_reassigned_instructor",
                    recipient_user_id=instructor.user_id,
                    recipient_address=instructor.email or instructor.phone,
                    subject=f"Vehicle changed for lesson {booking.booking_number}",
                    body=(
                        f"Lesson {booking.booking_number} has moved from vehicle "
                        f"{vehicle.registration_number} to replacement vehicle {replacement.registration_number}."
                    ),
                    payload={"booking_id": booking.id, "new_vehicle_id": replacement.id},
                    idempotency_key=f"breakdown:{maintenance.id}:booking:{booking.id}:reassigned_inst",
                )
        else:
            booking.needs_reassignment = True
            unassigned_ids.append(booking.id)
            enqueue_notification(
                db,
                event_type="vehicle_breakdown_action_required",
                recipient_user_id=instructor.user_id if instructor else None,
                recipient_address=(
                    (instructor.email or instructor.phone)
                    if instructor
                    else "ops@firstgear.com"
                ),
                subject=f"Urgent: Reassign or reschedule lesson {booking.booking_number}",
                body=(
                    f"Vehicle {vehicle.registration_number} broke down and no automatic replacement "
                    f"was available for booking {booking.booking_number}."
                ),
                payload={"booking_id": booking.id, "vehicle_id": vehicle.id},
                idempotency_key=f"breakdown:{maintenance.id}:booking:{booking.id}:urgent",
            )
            if student:
                enqueue_notification(
                    db,
                    event_type="vehicle_breakdown_learner_notice",
                    recipient_user_id=student.user_id,
                    recipient_address=student_recipient,
                    subject=f"Lesson {booking.booking_number} requires vehicle reassignment",
                    body=(
                        f"Vehicle {vehicle.registration_number} experienced a breakdown. "
                        f"Reception is assigning a replacement vehicle or new slot for your lesson {booking.booking_number}."
                    ),
                    payload={"booking_id": booking.id, "vehicle_id": vehicle.id},
                    idempotency_key=f"breakdown:{maintenance.id}:booking:{booking.id}:student_notice",
                )

    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_BREAKDOWN_REPORTED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        new_values={
            "maintenance_id": maintenance.id,
            "affected_count": len(affected),
            "reassigned_ids": reassigned_ids,
            "unassigned_ids": unassigned_ids,
        },
    )
    db.commit()
    db.refresh(maintenance)
    return {
        "vehicle_id": vehicle.id,
        "maintenance_record": maintenance,
        "affected_bookings_count": len(affected),
        "reassigned_booking_ids": reassigned_ids,
        "unassigned_booking_ids": unassigned_ids,
    }


def log_vehicle_fuel(
    db: Session, vehicle_id: int, data: FuelLogCreate, actor_user: User
) -> VehicleFuelLog:
    vehicle = db.scalar(
        select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update()
    )
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    logged_at = ensure_utc(data.logged_at, "logged_at") if data.logged_at else utc_now()
    if data.odometer_km > vehicle.odometer_km:
        vehicle.odometer_km = data.odometer_km

    fuel_log = VehicleFuelLog(
        vehicle_id=vehicle.id,
        logged_at=logged_at,
        litres=data.litres.quantize(Decimal("0.01")),
        cost=data.cost.quantize(Decimal("0.01")),
        odometer_km=data.odometer_km,
        fuel_station=data.fuel_station,
        filled_by_instructor_id=data.filled_by_instructor_id,
        recorded_by_id=actor_user.id,
        notes=data.notes,
    )
    db.add(fuel_log)
    db.flush()

    db.add(
        VehicleExpense(
            vehicle_id=vehicle.id,
            category=VehicleExpenseCategory.FUEL,
            amount=fuel_log.cost,
            incurred_on=to_business_tz(logged_at).date(),
            description=f"Fuel ({fuel_log.litres}L) at {fuel_log.fuel_station or 'station'}",
            vendor_name=fuel_log.fuel_station,
            fuel_log_id=fuel_log.id,
            recorded_by_id=actor_user.id,
        )
    )

    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_FUEL_LOGGED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        new_values={"fuel_log_id": fuel_log.id, "cost": fuel_log.cost},
    )
    db.commit()
    db.refresh(fuel_log)
    return fuel_log


def record_traffic_fine(
    db: Session, vehicle_id: int, data: TrafficFineCreate, actor_user: User
) -> TrafficFine:
    from app.modules.scheduling.models import LessonBooking, LessonBookingStatus

    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    violation_utc = ensure_utc(data.violation_at, "violation_at")

    # Automatically attribute fine to whoever was driving at violation_at.
    matching_booking = db.scalar(
        select(LessonBooking)
        .where(
            LessonBooking.vehicle_id == vehicle.id,
            LessonBooking.start_time <= violation_utc,
            LessonBooking.end_time > violation_utc,
            LessonBooking.status.notin_(
                [
                    LessonBookingStatus.CANCELLED_EARLY,
                    LessonBookingStatus.CANCELLED_LATE,
                ]
            ),
        )
        .order_by(LessonBooking.start_time.desc())
        .limit(1)
    )

    fine = TrafficFine(
        vehicle_id=vehicle.id,
        violation_at=violation_utc,
        challan_number=data.challan_number.strip().upper() if data.challan_number else None,
        violation_type=data.violation_type.strip(),
        location=data.location,
        amount=data.amount.quantize(Decimal("0.01")),
        status=data.status,
        attributed_lesson_id=matching_booking.id if matching_booking else None,
        attributed_instructor_id=(
            matching_booking.instructor_id if matching_booking else None
        ),
        attributed_student_id=(
            matching_booking.student_id if matching_booking else None
        ),
        paid_at=utc_now() if data.status == FineStatus.PAID else None,
        notes=data.notes,
        recorded_by_id=actor_user.id,
    )

    try:
        db.add(fine)
        db.flush()

        if fine.status == FineStatus.PAID:
            db.add(
                VehicleExpense(
                    vehicle_id=vehicle.id,
                    category=VehicleExpenseCategory.FINE,
                    amount=fine.amount,
                    incurred_on=to_business_tz(violation_utc).date(),
                    description=f"Traffic fine: {fine.violation_type}",
                    reference_number=fine.challan_number,
                    traffic_fine_id=fine.id,
                    recorded_by_id=actor_user.id,
                )
            )

        record_audit(
            db,
            actor_user=actor_user,
            action="TRAFFIC_FINE_RECORDED",
            entity_type="traffic_fine",
            entity_id=fine.id,
            new_values={
                "vehicle_id": vehicle.id,
                "amount": fine.amount,
                "attributed_lesson_id": fine.attributed_lesson_id,
                "attributed_instructor_id": fine.attributed_instructor_id,
            },
        )
        db.commit()
        db.refresh(fine)
        return fine
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Challan number already exists")


def pay_traffic_fine(db: Session, fine_id: int, actor_user: User) -> TrafficFine:
    fine = db.scalar(
        select(TrafficFine).where(TrafficFine.id == fine_id).with_for_update()
    )
    if not fine:
        raise HTTPException(404, "Traffic fine not found")
    if fine.status == FineStatus.PAID:
        raise HTTPException(409, "Traffic fine is already marked paid")
    if fine.status == FineStatus.WAIVED:
        raise HTTPException(409, "Waived fine cannot be marked paid")

    fine.status = FineStatus.PAID
    fine.paid_at = utc_now()

    existing_exp = db.scalar(
        select(VehicleExpense).where(VehicleExpense.traffic_fine_id == fine.id)
    )
    if not existing_exp:
        db.add(
            VehicleExpense(
                vehicle_id=fine.vehicle_id,
                category=VehicleExpenseCategory.FINE,
                amount=fine.amount,
                incurred_on=business_today(),
                description=f"Traffic fine paid: {fine.violation_type}",
                reference_number=fine.challan_number,
                traffic_fine_id=fine.id,
                recorded_by_id=actor_user.id,
            )
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="TRAFFIC_FINE_PAID",
        entity_type="traffic_fine",
        entity_id=fine.id,
    )
    db.commit()
    db.refresh(fine)
    return fine


def record_vehicle_expense(
    db: Session, vehicle_id: int, data: VehicleExpenseCreate, actor_user: User
) -> VehicleExpense:
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(404, "Vehicle not found")

    expense = VehicleExpense(
        vehicle_id=vehicle.id,
        category=data.category,
        amount=data.amount.quantize(Decimal("0.01")),
        incurred_on=data.incurred_on,
        description=data.description.strip(),
        vendor_name=data.vendor_name,
        reference_number=data.reference_number,
        recorded_by_id=actor_user.id,
    )
    db.add(expense)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="VEHICLE_EXPENSE_RECORDED",
        entity_type="vehicle",
        entity_id=vehicle.id,
        new_values={
            "expense_id": expense.id,
            "category": expense.category.value,
            "amount": expense.amount,
        },
    )
    db.commit()
    db.refresh(expense)
    return expense


def calculate_vehicle_operating_costs(
    db: Session,
    *,
    vehicle_id: int | None = None,
    category: VehicleExpenseCategory | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    query = select(
        VehicleExpense.category,
        func.coalesce(func.sum(VehicleExpense.amount), 0),
    )
    if vehicle_id is not None:
        query = query.where(VehicleExpense.vehicle_id == vehicle_id)
    if category is not None:
        query = query.where(VehicleExpense.category == category)
    if start_date is not None:
        query = query.where(VehicleExpense.incurred_on >= start_date)
    if end_date is not None:
        query = query.where(VehicleExpense.incurred_on <= end_date)

    rows = db.execute(query.group_by(VehicleExpense.category)).all()
    by_category = {
        cat.value: Decimal(str(amount)).quantize(Decimal("0.01"))
        for cat, amount in rows
    }
    total = sum(by_category.values(), Decimal("0.00")).quantize(Decimal("0.01"))
    return {
        "vehicle_id": vehicle_id,
        "start_date": start_date,
        "end_date": end_date,
        "total_cost": total,
        "by_category": by_category,
    }


def get_vehicle_expiry_alerts(db: Session, *, days_ahead: int = 30) -> list[dict]:
    today = business_today()
    cutoff = today + timedelta(days=days_ahead)

    vehicles = db.scalars(
        select(Vehicle).where(Vehicle.is_active.is_(True)).order_by(Vehicle.id)
    ).all()

    alerts = []
    for v in vehicles:
        due_items = []
        for field, label in [
            ("insurance_expiry", "Insurance"),
            ("registration_expiry", "Registration"),
            ("puc_expiry", "Pollution Certificate (PUC)"),
            ("fitness_expiry", "Fitness Certificate"),
            ("service_due_date", "Scheduled Service"),
        ]:
            dt = getattr(v, field)
            if dt is not None and dt <= cutoff:
                due_items.append(
                    {
                        "type": field,
                        "label": label,
                        "due_date": dt.isoformat(),
                        "expired": dt < today,
                    }
                )
        if (
            v.service_due_odometer_km is not None
            and v.odometer_km >= v.service_due_odometer_km
        ):
            due_items.append(
                {
                    "type": "service_due_odometer_km",
                    "label": "Odometer Service Due",
                    "odometer_km": v.odometer_km,
                    "due_odometer_km": v.service_due_odometer_km,
                    "expired": True,
                }
            )
        if due_items:
            alerts.append(
                {
                    "vehicle_id": v.id,
                    "registration_number": v.registration_number,
                    "vehicle_type": v.vehicle_type.value,
                    "alerts": due_items,
                }
            )
    return alerts
