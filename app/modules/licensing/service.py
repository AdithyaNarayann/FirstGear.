import calendar
from datetime import date, timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.timezone import business_today, ensure_utc, to_business_tz, utc_now
from app.modules.audit.service import record_audit
from app.modules.courses.models import Enrollment
from app.modules.fleet.models import Vehicle
from app.modules.identity.models import User
from app.modules.instructors.models import VehicleCategory
from app.modules.lessons.models import CourseReview, ReviewStatus
from app.modules.licensing.models import (
    LicenceCase,
    LicenceStage,
    RTOTestAttempt,
    RTOTestOutcome,
)
from app.modules.licensing.schemas import (
    DrivingLicenceRecordRequest,
    LearnersLicenceRecordRequest,
    LicenceCaseCreate,
    RTOTestBookRequest,
    RTOTestResultRequest,
)
from app.modules.notifications.service import enqueue_notification
from app.modules.scheduling.models import (
    LessonBooking,
    LessonBookingEvent,
    LessonBookingStatus,
    LessonSessionType,
)
from app.modules.scheduling.service import (
    _is_exclusion_violation,
    _vehicle_has_block_or_conflict,
    find_available_vehicle_for_slot,
)
from app.modules.students.models import Student, StudentLicenceStatus


def add_calendar_months(start: date, months: int) -> date:
    month_index = start.month - 1 + months
    year = start.year + month_index // 12
    month = month_index % 12 + 1
    max_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(start.day, max_day))


def create_licence_case(
    db: Session, data: LicenceCaseCreate, actor_user: User
) -> LicenceCase:
    student = db.get(Student, data.student_id)
    if not student:
        raise HTTPException(404, "Student not found")

    if data.enrollment_id is not None:
        enrollment = db.get(Enrollment, data.enrollment_id)
        if not enrollment or enrollment.student_id != student.id:
            raise HTTPException(400, "Enrolment does not belong to this student")

    stage = LicenceStage.DOCUMENTS_PENDING
    if data.ll_application_number or data.ll_application_date:
        stage = LicenceStage.LL_APPLIED
        student.licence_status = StudentLicenceStatus.LL_APPLIED

    case = LicenceCase(
        student_id=student.id,
        enrollment_id=data.enrollment_id,
        rto_office=data.rto_office.strip(),
        vehicle_class=data.vehicle_class.strip().upper(),
        stage=stage,
        documents_submitted=data.documents_submitted,
        ll_application_number=data.ll_application_number,
        ll_application_date=data.ll_application_date,
        notes=data.notes,
    )
    db.add(case)
    db.flush()
    record_audit(
        db,
        actor_user=actor_user,
        action="LICENCE_CASE_CREATED",
        entity_type="licence_case",
        entity_id=case.id,
        new_values={"student_id": student.id, "rto_office": case.rto_office},
    )
    db.commit()
    db.refresh(case)
    return case


def record_learners_licence(
    db: Session,
    *,
    case_id: int,
    data: LearnersLicenceRecordRequest,
    actor_user: User,
) -> LicenceCase:
    case = db.scalar(
        select(LicenceCase).where(LicenceCase.id == case_id).with_for_update()
    )
    if not case:
        raise HTTPException(404, "Licence case not found")

    eligibility_date = data.ll_issue_date + timedelta(days=30)
    expiry_date = add_calendar_months(data.ll_issue_date, 6)
    today = business_today()

    case.ll_number = data.ll_number.strip().upper()
    case.ll_issue_date = data.ll_issue_date
    case.dl_eligibility_date = eligibility_date
    case.ll_expiry_date = expiry_date
    case.documents_submitted = data.documents_submitted
    if data.notes:
        case.notes = data.notes

    if expiry_date < today:
        case.stage = LicenceStage.LL_EXPIRED
        new_student_status = StudentLicenceStatus.EXPIRED
    elif today >= eligibility_date:
        case.stage = LicenceStage.DL_ELIGIBLE
        new_student_status = StudentLicenceStatus.LL_ISSUED
    else:
        case.stage = LicenceStage.LL_ISSUED
        new_student_status = StudentLicenceStatus.LL_ISSUED

    student = db.scalar(
        select(Student).where(Student.id == case.student_id).with_for_update()
    )
    if student:
        student.has_learner_license = True
        student.licence_status = new_student_status
        enqueue_notification(
            db,
            event_type="learners_licence_recorded",
            recipient_user_id=student.user_id,
            recipient_address=student.email or student.phone,
            subject="Learner's licence details recorded",
            body=(
                f"Learner's licence {case.ll_number} recorded. You become eligible for the "
                f"driving test on {eligibility_date.isoformat()}. Licence expires on {expiry_date.isoformat()}."
            ),
            payload={
                "licence_case_id": case.id,
                "dl_eligibility_date": eligibility_date.isoformat(),
                "ll_expiry_date": expiry_date.isoformat(),
            },
            idempotency_key=f"ll_issued:{case.id}:{case.ll_number}",
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="LEARNERS_LICENCE_RECORDED",
        entity_type="licence_case",
        entity_id=case.id,
        new_values={
            "ll_number": case.ll_number,
            "ll_issue_date": case.ll_issue_date,
            "dl_eligibility_date": eligibility_date,
            "ll_expiry_date": expiry_date,
        },
    )

    try:
        db.commit()
        db.refresh(case)
        return case
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Learner's licence number already exists")


def _find_practised_vehicle_id(db: Session, student_id: int) -> int | None:
    row = db.execute(
        select(LessonBooking.vehicle_id, func.count(LessonBooking.id).label("cnt"))
        .where(
            LessonBooking.student_id == student_id,
            LessonBooking.vehicle_id.is_not(None),
            LessonBooking.status == LessonBookingStatus.COMPLETED,
        )
        .group_by(LessonBooking.vehicle_id)
        .order_by(func.count(LessonBooking.id).desc(), func.max(LessonBooking.start_time).desc())
        .limit(1)
    ).first()
    if row:
        return row[0]
    return db.scalar(
        select(LessonBooking.vehicle_id)
        .where(
            LessonBooking.student_id == student_id,
            LessonBooking.vehicle_id.is_not(None),
            LessonBooking.status.in_(
                [LessonBookingStatus.SCHEDULED, LessonBookingStatus.RESCHEDULED]
            ),
        )
        .order_by(LessonBooking.start_time.desc())
        .limit(1)
    )


def book_rto_driving_test(
    db: Session,
    *,
    case_id: int,
    data: RTOTestBookRequest,
    actor_user: User,
) -> RTOTestAttempt:
    case = db.scalar(
        select(LicenceCase).where(LicenceCase.id == case_id).with_for_update()
    )
    if not case:
        raise HTTPException(404, "Licence case not found")

    if case.ll_issue_date is None or case.dl_eligibility_date is None or case.ll_expiry_date is None:
        raise HTTPException(
            409,
            "Learner's licence must be issued before booking an RTO driving test",
        )

    test_start_utc = ensure_utc(data.test_date, "test_date")
    test_end_utc = test_start_utc + timedelta(minutes=data.duration_minutes)
    test_local_date = to_business_tz(test_start_utc).date()

    if test_local_date < case.dl_eligibility_date:
        raise HTTPException(
            400,
            (
                f"Driving test cannot be scheduled before {case.dl_eligibility_date.isoformat()} "
                "(30-day minimum wait after learner's licence issue)"
            ),
        )

    if test_local_date > case.ll_expiry_date:
        raise HTTPException(
            400,
            (
                f"Learner's licence expires on {case.ll_expiry_date.isoformat()}; "
                "cannot book test after expiry"
            ),
        )

    active_attempt = db.scalar(
        select(RTOTestAttempt).where(
            RTOTestAttempt.licence_case_id == case.id,
            RTOTestAttempt.outcome == RTOTestOutcome.SCHEDULED,
        )
    )
    if active_attempt:
        raise HTTPException(
            409, "An active RTO test attempt is already scheduled for this case"
        )

    last_attempt = db.scalar(
        select(RTOTestAttempt)
        .where(RTOTestAttempt.licence_case_id == case.id)
        .order_by(RTOTestAttempt.attempt_number.desc())
        .limit(1)
    )
    if (
        last_attempt
        and last_attempt.outcome == RTOTestOutcome.FAILED
        and last_attempt.retest_eligible_from is not None
        and test_local_date < last_attempt.retest_eligible_from
    ):
        raise HTTPException(
            400,
            f"Retest cannot be scheduled before {last_attempt.retest_eligible_from.isoformat()}",
        )

    attempt_number = (last_attempt.attempt_number + 1) if last_attempt else 1
    practised_vehicle_id = _find_practised_vehicle_id(db, case.student_id)

    assigned_vehicle: Vehicle | None = None
    booking: LessonBooking | None = None

    required_category = (
        VehicleCategory.SCOOTER
        if "MCW" in case.vehicle_class.upper() or "SCOOTER" in case.vehicle_class.upper()
        else VehicleCategory.DUAL_CONTROL_CAR
    )

    if data.vehicle_id is not None:
        veh = db.scalar(
            select(Vehicle).where(Vehicle.id == data.vehicle_id).with_for_update()
        )
        if not veh or not veh.is_active:
            raise HTTPException(404, "Requested vehicle not found or inactive")
        if _vehicle_has_block_or_conflict(db, veh.id, test_start_utc, test_end_utc):
            raise HTTPException(409, "Requested vehicle is not available for test day")
        assigned_vehicle = veh
    elif data.require_school_vehicle:
        assigned_vehicle = find_available_vehicle_for_slot(
            db,
            vehicle_type=required_category,
            start_time=test_start_utc,
            end_time=test_end_utc,
            preferred_vehicle_id=practised_vehicle_id,
        )
        if not assigned_vehicle and data.require_school_vehicle:
            raise HTTPException(
                409, "No available school vehicle for the requested RTO test slot"
            )
        if assigned_vehicle:
            assigned_vehicle = db.scalar(
                select(Vehicle)
                .where(Vehicle.id == assigned_vehicle.id)
                .with_for_update()
            )

    if assigned_vehicle is not None:
        booking = LessonBooking(
            booking_number=f"FG-RTO-{uuid4().hex[:10].upper()}",
            is_trial=False,
            student_id=case.student_id,
            enrollment_id=case.enrollment_id,
            session_type=LessonSessionType.RTO_TEST,
            instructor_id=None,
            vehicle_id=assigned_vehicle.id,
            classroom_id=None,
            pickup_buffer_minutes=0,
            effective_start_time=test_start_utc,
            start_time=test_start_utc,
            end_time=test_end_utc,
            status=LessonBookingStatus.SCHEDULED,
            created_by_id=actor_user.id,
        )
        db.add(booking)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            if _is_exclusion_violation(exc):
                raise HTTPException(
                    409,
                    "Selected vehicle or learner already has an overlapping booking at test time",
                )
            raise

        db.add(
            LessonBookingEvent(
                booking_id=booking.id,
                event_type="rto_test_vehicle_reserved",
                actor_user_id=actor_user.id,
                new_start_time=booking.start_time,
                new_end_time=booking.end_time,
                new_vehicle_id=assigned_vehicle.id,
                notes=f"RTO driving test attempt #{attempt_number}",
            )
        )

    attempt = RTOTestAttempt(
        licence_case_id=case.id,
        student_id=case.student_id,
        attempt_number=attempt_number,
        test_date=test_start_utc,
        rto_office=(data.rto_office or case.rto_office).strip(),
        practised_vehicle_id=practised_vehicle_id,
        assigned_vehicle_id=assigned_vehicle.id if assigned_vehicle else None,
        booking_id=booking.id if booking else None,
        outcome=RTOTestOutcome.SCHEDULED,
    )
    db.add(attempt)
    db.flush()

    case.stage = LicenceStage.TEST_SCHEDULED
    student = db.get(Student, case.student_id)
    if student:
        enqueue_notification(
            db,
            event_type="rto_test_scheduled",
            recipient_user_id=student.user_id,
            recipient_address=student.email or student.phone,
            subject=f"RTO driving test scheduled ({attempt.rto_office})",
            body=(
                f"RTO driving test attempt #{attempt.attempt_number} scheduled for "
                f"{to_business_tz(test_start_utc).strftime('%Y-%m-%d %I:%M %p %Z')} "
                f"at {attempt.rto_office}."
            ),
            payload={"attempt_id": attempt.id, "licence_case_id": case.id},
            idempotency_key=f"rto_test_booked:{attempt.id}",
        )

    record_audit(
        db,
        actor_user=actor_user,
        action="RTO_TEST_BOOKED",
        entity_type="rto_test_attempt",
        entity_id=attempt.id,
        new_values={
            "licence_case_id": case.id,
            "attempt_number": attempt_number,
            "practised_vehicle_id": practised_vehicle_id,
            "assigned_vehicle_id": attempt.assigned_vehicle_id,
        },
    )
    db.commit()
    db.refresh(attempt)
    return attempt


def record_rto_test_result(
    db: Session,
    *,
    attempt_id: int,
    data: RTOTestResultRequest,
    actor_user: User,
) -> RTOTestAttempt:
    attempt = db.scalar(
        select(RTOTestAttempt)
        .where(RTOTestAttempt.id == attempt_id)
        .with_for_update()
    )
    if not attempt:
        raise HTTPException(404, "RTO test attempt not found")

    if attempt.outcome != RTOTestOutcome.SCHEDULED:
        raise HTTPException(
            409, f"RTO test outcome already recorded ({attempt.outcome.value})"
        )
    if data.outcome == RTOTestOutcome.SCHEDULED:
        raise HTTPException(422, "Provide passed, failed, absent, or cancelled outcome")

    case = db.scalar(
        select(LicenceCase)
        .where(LicenceCase.id == attempt.licence_case_id)
        .with_for_update()
    )
    now = utc_now()
    attempt.outcome = data.outcome
    attempt.failure_reason = data.failure_reason
    attempt.recorded_by_id = actor_user.id
    attempt.recorded_at = now

    if attempt.booking_id is not None:
        booking = db.scalar(
            select(LessonBooking)
            .where(LessonBooking.id == attempt.booking_id)
            .with_for_update()
        )
        if booking and booking.status in (
            LessonBookingStatus.SCHEDULED,
            LessonBookingStatus.RESCHEDULED,
        ):
            booking.status = (
                LessonBookingStatus.CANCELLED_EARLY
                if data.outcome == RTOTestOutcome.CANCELLED
                else LessonBookingStatus.COMPLETED
            )

    student = db.get(Student, attempt.student_id)
    if data.outcome == RTOTestOutcome.PASSED:
        from app.modules.courses.service import auto_offer_next_course_for_licence_pass

        case.stage = LicenceStage.TEST_PASSED
        review = CourseReview(
            student_id=attempt.student_id,
            enrollment_id=case.enrollment_id,
            status=ReviewStatus.REQUESTED,
            requested_at=now,
        )
        db.add(review)
        db.flush()
        offer = auto_offer_next_course_for_licence_pass(
            db,
            student_id=attempt.student_id,
            source_enrollment_id=case.enrollment_id,
            source_licence_case_id=case.id,
            offered_by_id=actor_user.id,
        )
        if student:
            enqueue_notification(
                db,
                event_type="rto_test_passed_review_request",
                recipient_user_id=student.user_id,
                recipient_address=student.email or student.phone,
                subject="Congratulations on passing your driving test!",
                body=(
                    "Congratulations! You passed your RTO driving test. "
                    "Please share a quick review of your training and check your recommended next-course offer."
                ),
                payload={
                    "review_id": review.id,
                    "licence_case_id": case.id,
                    "offer_id": offer.id if offer else None,
                },
                idempotency_key=f"rto_passed:{attempt.id}",
            )
    elif data.outcome in (RTOTestOutcome.FAILED, RTOTestOutcome.ABSENT):
        case.stage = LicenceStage.TEST_FAILED
        test_local_date = to_business_tz(attempt.test_date).date()
        attempt.retest_eligible_from = test_local_date + timedelta(
            days=data.retest_wait_days
        )
        if student:
            enqueue_notification(
                db,
                event_type="rto_test_failed_retest_guidance",
                recipient_user_id=student.user_id,
                recipient_address=student.email or student.phone,
                subject="RTO test result and next steps",
                body=(
                    f"Don't worry — you can book extra practice lessons and schedule a retest "
                    f"from {attempt.retest_eligible_from.isoformat()}."
                ),
                payload={
                    "attempt_id": attempt.id,
                    "retest_eligible_from": attempt.retest_eligible_from.isoformat(),
                },
                idempotency_key=f"rto_failed:{attempt.id}",
            )
    else:
        case.stage = LicenceStage.DL_ELIGIBLE

    record_audit(
        db,
        actor_user=actor_user,
        action="RTO_TEST_RESULT_RECORDED",
        entity_type="rto_test_attempt",
        entity_id=attempt.id,
        new_values={
            "outcome": attempt.outcome.value,
            "failure_reason": attempt.failure_reason,
            "retest_eligible_from": attempt.retest_eligible_from,
        },
    )
    db.commit()
    db.refresh(attempt)
    return attempt


def record_final_driving_licence(
    db: Session,
    *,
    case_id: int,
    data: DrivingLicenceRecordRequest,
    actor_user: User,
) -> LicenceCase:
    case = db.scalar(
        select(LicenceCase).where(LicenceCase.id == case_id).with_for_update()
    )
    if not case:
        raise HTTPException(404, "Licence case not found")
    if case.stage not in (LicenceStage.TEST_PASSED, LicenceStage.DL_ISSUED):
        raise HTTPException(
            409,
            "Final driving licence can only be recorded after passing the RTO driving test",
        )

    case.dl_number = data.dl_number.strip().upper()
    case.dl_issue_date = data.dl_issue_date
    case.dl_expiry_date = data.dl_expiry_date or add_calendar_months(
        data.dl_issue_date, 240
    )
    case.dl_application_number = data.dl_application_number
    if data.notes:
        case.notes = data.notes
    case.stage = LicenceStage.DL_ISSUED

    student = db.scalar(
        select(Student).where(Student.id == case.student_id).with_for_update()
    )
    if student:
        student.licence_status = StudentLicenceStatus.DL_ISSUED

    record_audit(
        db,
        actor_user=actor_user,
        action="FINAL_DRIVING_LICENCE_RECORDED",
        entity_type="licence_case",
        entity_id=case.id,
        new_values={
            "dl_number": case.dl_number,
            "dl_issue_date": case.dl_issue_date,
            "dl_expiry_date": case.dl_expiry_date,
        },
    )

    try:
        db.commit()
        db.refresh(case)
        return case
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Driving licence number already exists")


def get_expiring_learner_licences(db: Session, days_ahead: int = 30) -> list[LicenceCase]:
    cutoff = business_today() + timedelta(days=days_ahead)
    return list(
        db.scalars(
            select(LicenceCase)
            .where(
                LicenceCase.ll_expiry_date.is_not(None),
                LicenceCase.ll_expiry_date <= cutoff,
                LicenceCase.stage.notin_(
                    [LicenceStage.DL_ISSUED, LicenceStage.TEST_PASSED]
                ),
            )
            .order_by(LicenceCase.ll_expiry_date.asc())
        ).all()
    )
