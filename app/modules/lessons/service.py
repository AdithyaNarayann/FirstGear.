from collections import defaultdict

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.timezone import utc_now
from app.modules.audit.service import record_audit
from app.modules.courses.models import CreditEntryReason
from app.modules.courses.service import consume_component_credit
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import Instructor
from app.modules.lessons.models import (
    CourseReview,
    DrivingSkill,
    LessonEvaluation,
    ReviewStatus,
    SkillProgressRecord,
)
from app.modules.lessons.schemas import (
    CourseReviewSubmitRequest,
    LessonCompleteRequest,
)
from app.modules.notifications.service import enqueue_notification
from app.modules.scheduling.models import (
    LessonBooking,
    LessonBookingEvent,
    LessonBookingStatus,
)
from app.modules.students.models import Guardian, Student, StudentGuardian


def complete_lesson_booking(
    db: Session,
    *,
    booking_id: int,
    data: LessonCompleteRequest,
    actor_user: User,
) -> dict:
    booking = db.scalar(
        select(LessonBooking)
        .where(LessonBooking.id == booking_id)
        .with_for_update()
    )
    if not booking:
        raise HTTPException(404, "Booking not found")

    if actor_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(
            select(Instructor).where(Instructor.user_id == actor_user.id)
        )
        if not inst or booking.instructor_id != inst.id:
            raise HTTPException(
                403, "You can only complete lessons assigned to you"
            )
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Not authorised to complete lessons")

    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
        LessonBookingStatus.IN_PROGRESS,
    ):
        raise HTTPException(
            409,
            f"Cannot complete a lesson in {booking.status.value} state",
        )

    if booking.student_id is None or booking.instructor_id is None:
        raise HTTPException(
            409, "Lesson booking requires assigned student and instructor"
        )

    skill_ids = [item.skill_id for item in data.skills_practised]
    if len(set(skill_ids)) != len(skill_ids):
        raise HTTPException(422, "Duplicate skill_id entries in skills_practised")

    skills = db.scalars(
        select(DrivingSkill).where(
            DrivingSkill.id.in_(skill_ids), DrivingSkill.is_active.is_(True)
        )
    ).all()
    skill_map = {s.id: s for s in skills}
    if len(skill_map) != len(skill_ids):
        raise HTTPException(404, "One or more driving skills not found or inactive")

    now = utc_now()
    booking.status = LessonBookingStatus.COMPLETED

    if (
        not booking.is_trial
        and booking.enrollment_id is not None
        and booking.enrollment_component_id is not None
        and not booking.credit_consumed
    ):
        ledger_entry = consume_component_credit(
            db,
            enrollment_id=booking.enrollment_id,
            enrollment_component_id=booking.enrollment_component_id,
            reason=CreditEntryReason.LESSON_CONSUMPTION,
            idempotency_key=f"booking:{booking.id}:consume",
            notes=f"Completed lesson {booking.booking_number}",
            actor_user_id=actor_user.id,
        )
        booking.credit_consumed = True
        booking.credit_ledger_entry_id = ledger_entry.id

    evaluation = LessonEvaluation(
        booking_id=booking.id,
        student_id=booking.student_id,
        instructor_id=booking.instructor_id,
        overall_rating=data.overall_rating,
        summary_notes=data.summary_notes.strip(),
        weak_areas=data.weak_areas,
        improvement_areas=data.improvement_areas,
        recommended_next_practice=data.recommended_next_practice,
        recorded_at=now,
    )
    db.add(evaluation)
    db.flush()

    skill_records = []
    for item in data.skills_practised:
        rec = SkillProgressRecord(
            evaluation_id=evaluation.id,
            booking_id=booking.id,
            student_id=booking.student_id,
            instructor_id=booking.instructor_id,
            skill_id=item.skill_id,
            rating=item.rating,
            notes=item.notes,
            weak_area_flagged=item.weak_area_flagged,
            recorded_at=now,
        )
        db.add(rec)
        skill_records.append(rec)
    db.flush()

    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type="lesson_completed",
            actor_user_id=actor_user.id,
            notes=f"Overall rating {data.overall_rating}/5",
        )
    )

    student = db.get(Student, booking.student_id)
    if student:
        enqueue_notification(
            db,
            event_type="lesson_completed",
            recipient_user_id=student.user_id,
            recipient_address=student.email or student.phone,
            subject=f"Lesson summary: {booking.booking_number}",
            body=(
                f"Lesson {booking.booking_number} completed. Rating: {data.overall_rating}/5. "
                f"Next practice: {data.recommended_next_practice or 'Continue regular practice.'}"
            ),
            payload={"booking_id": booking.id, "evaluation_id": evaluation.id},
            idempotency_key=f"lesson_completed:student:{booking.id}",
        )
        guardian_rows = db.execute(
            select(Guardian)
            .join(StudentGuardian, StudentGuardian.guardian_id == Guardian.id)
            .where(
                StudentGuardian.student_id == student.id,
                StudentGuardian.can_receive_notifications.is_(True),
            )
        ).all()
        for (guardian,) in guardian_rows:
            enqueue_notification(
                db,
                event_type="lesson_completed_guardian",
                recipient_user_id=guardian.user_id,
                recipient_address=guardian.email or guardian.phone,
                subject=f"Progress update for {student.full_name}",
                body=(
                    f"{student.full_name} completed lesson {booking.booking_number} "
                    f"with overall rating {data.overall_rating}/5."
                ),
                payload={"booking_id": booking.id, "student_id": student.id},
                idempotency_key=f"lesson_completed:guardian:{guardian.id}:{booking.id}",
            )

    record_audit(
        db,
        actor_user=actor_user,
        action="LESSON_COMPLETED",
        entity_type="lesson_booking",
        entity_id=booking.id,
        new_values={
            "evaluation_id": evaluation.id,
            "overall_rating": evaluation.overall_rating,
            "credit_consumed": booking.credit_consumed,
        },
    )
    db.commit()
    db.refresh(evaluation)

    return {
        "id": evaluation.id,
        "booking_id": evaluation.booking_id,
        "student_id": evaluation.student_id,
        "instructor_id": evaluation.instructor_id,
        "overall_rating": evaluation.overall_rating,
        "summary_notes": evaluation.summary_notes,
        "weak_areas": evaluation.weak_areas,
        "improvement_areas": evaluation.improvement_areas,
        "recommended_next_practice": evaluation.recommended_next_practice,
        "recorded_at": evaluation.recorded_at,
        "skills": [
            {
                "id": r.id,
                "evaluation_id": r.evaluation_id,
                "booking_id": r.booking_id,
                "student_id": r.student_id,
                "instructor_id": r.instructor_id,
                "skill_id": r.skill_id,
                "skill_code": skill_map[r.skill_id].code,
                "skill_name": skill_map[r.skill_id].name,
                "rating": r.rating,
                "notes": r.notes,
                "weak_area_flagged": r.weak_area_flagged,
                "recorded_at": r.recorded_at,
            }
            for r in skill_records
        ],
    }


def mark_booking_no_show(
    db: Session, *, booking_id: int, actor_user: User
) -> LessonBooking:
    booking = db.scalar(
        select(LessonBooking)
        .where(LessonBooking.id == booking_id)
        .with_for_update()
    )
    if not booking:
        raise HTTPException(404, "Booking not found")

    if actor_user.role == UserRole.INSTRUCTOR:
        inst = db.scalar(
            select(Instructor).where(Instructor.user_id == actor_user.id)
        )
        if not inst or booking.instructor_id != inst.id:
            raise HTTPException(403, "Not authorised for this booking")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions")

    if booking.status not in (
        LessonBookingStatus.SCHEDULED,
        LessonBookingStatus.RESCHEDULED,
    ):
        raise HTTPException(409, f"Cannot mark {booking.status.value} booking as no-show")

    booking.status = LessonBookingStatus.NO_SHOW
    if (
        not booking.is_trial
        and booking.enrollment_id is not None
        and booking.enrollment_component_id is not None
        and not booking.credit_consumed
    ):
        entry = consume_component_credit(
            db,
            enrollment_id=booking.enrollment_id,
            enrollment_component_id=booking.enrollment_component_id,
            reason=CreditEntryReason.LESSON_CONSUMPTION,
            idempotency_key=f"booking:{booking.id}:consume",
            notes=f"Learner no-show for {booking.booking_number}",
            actor_user_id=actor_user.id,
        )
        booking.credit_consumed = True
        booking.credit_ledger_entry_id = entry.id

    db.add(
        LessonBookingEvent(
            booking_id=booking.id,
            event_type="lesson_no_show",
            actor_user_id=actor_user.id,
            notes="Marked as learner no-show",
        )
    )
    record_audit(
        db,
        actor_user=actor_user,
        action="LESSON_NO_SHOW",
        entity_type="lesson_booking",
        entity_id=booking.id,
        new_values={"credit_consumed": booking.credit_consumed},
    )
    db.commit()
    db.refresh(booking)
    return booking


def get_student_progress_report(db: Session, student_id: int) -> dict:
    evaluations = db.scalars(
        select(LessonEvaluation)
        .where(LessonEvaluation.student_id == student_id)
        .order_by(LessonEvaluation.recorded_at.desc(), LessonEvaluation.id.desc())
    ).all()

    inst_ids = {ev.instructor_id for ev in evaluations}
    bkg_ids = {ev.booking_id for ev in evaluations}
    inst_map = (
        {
            i.id: i.full_name
            for i in db.scalars(
                select(Instructor).where(Instructor.id.in_(inst_ids))
            ).all()
        }
        if inst_ids
        else {}
    )
    bkg_map = (
        {
            b.id: b.booking_number
            for b in db.scalars(
                select(LessonBooking).where(LessonBooking.id.in_(bkg_ids))
            ).all()
        }
        if bkg_ids
        else {}
    )

    records = db.execute(
        select(SkillProgressRecord, DrivingSkill)
        .join(DrivingSkill, DrivingSkill.id == SkillProgressRecord.skill_id)
        .where(SkillProgressRecord.student_id == student_id)
        .order_by(
            SkillProgressRecord.recorded_at.asc(),
            SkillProgressRecord.id.asc(),
        )
    ).all()

    records_by_eval: dict[int, list[dict]] = defaultdict(list)
    skill_summary: dict[int, dict] = {}
    weak_skills: set[str] = set()

    for rec, skill in records:
        item = {
            "id": rec.id,
            "evaluation_id": rec.evaluation_id,
            "booking_id": rec.booking_id,
            "student_id": rec.student_id,
            "instructor_id": rec.instructor_id,
            "skill_id": rec.skill_id,
            "skill_code": skill.code,
            "skill_name": skill.name,
            "rating": rec.rating,
            "notes": rec.notes,
            "weak_area_flagged": rec.weak_area_flagged,
            "recorded_at": rec.recorded_at,
        }
        records_by_eval[rec.evaluation_id].append(item)

        if skill.id not in skill_summary:
            skill_summary[skill.id] = {
                "skill_id": skill.id,
                "skill_code": skill.code,
                "skill_name": skill.name,
                "attempts": 0,
                "first_rating": rec.rating,
                "latest_rating": rec.rating,
                "ratings": [],
                "weak_area_flagged": False,
            }
        entry = skill_summary[skill.id]
        entry["attempts"] += 1
        entry["latest_rating"] = rec.rating
        entry["ratings"].append(rec.rating)
        entry["weak_area_flagged"] = rec.weak_area_flagged
        if rec.weak_area_flagged or rec.rating <= 2:
            weak_skills.add(skill.name)
        elif rec.rating >= 4 and skill.name in weak_skills and not rec.weak_area_flagged:
            weak_skills.discard(skill.name)

    skill_overview = []
    for entry in skill_summary.values():
        ratings = entry.pop("ratings")
        entry["average_rating"] = round(sum(ratings) / len(ratings), 2)
        entry["improvement_delta"] = entry["latest_rating"] - entry["first_rating"]
        skill_overview.append(entry)

    return {
        "student_id": student_id,
        "total_evaluations": len(evaluations),
        "average_overall_rating": (
            round(
                sum(e.overall_rating for e in evaluations) / len(evaluations),
                2,
            )
            if evaluations
            else None
        ),
        "flagged_weak_skills": sorted(weak_skills),
        "skill_summary": skill_overview,
        "evaluations": [
            {
                "id": ev.id,
                "booking_id": ev.booking_id,
                "booking_number": bkg_map.get(ev.booking_id),
                "student_id": ev.student_id,
                "instructor_id": ev.instructor_id,
                "instructor_name": inst_map.get(ev.instructor_id),
                "overall_rating": ev.overall_rating,
                "summary_notes": ev.summary_notes,
                "weak_areas": ev.weak_areas,
                "improvement_areas": ev.improvement_areas,
                "recommended_next_practice": ev.recommended_next_practice,
                "recorded_at": ev.recorded_at,
                "skills": records_by_eval.get(ev.id, []),
            }
            for ev in evaluations
        ],
    }


def submit_course_review(
    db: Session,
    *,
    review_id: int,
    data: CourseReviewSubmitRequest,
    actor_user: User,
) -> CourseReview:
    review = db.scalar(
        select(CourseReview).where(CourseReview.id == review_id).with_for_update()
    )
    if not review:
        raise HTTPException(404, "Review request not found")

    if actor_user.role == UserRole.STUDENT:
        student = db.get(Student, review.student_id)
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only submit your own course review")
    elif actor_user.role not in (UserRole.ADMIN, UserRole.RECEPTIONIST):
        raise HTTPException(403, "Insufficient permissions")

    if review.status == ReviewStatus.SUBMITTED:
        raise HTTPException(409, "Review has already been submitted")

    review.rating = data.rating
    review.comment = data.comment
    review.status = ReviewStatus.SUBMITTED
    review.submitted_at = utc_now()

    record_audit(
        db,
        actor_user=actor_user,
        action="COURSE_REVIEW_SUBMITTED",
        entity_type="course_review",
        entity_id=review.id,
        new_values={"rating": review.rating},
    )
    db.commit()
    db.refresh(review)
    return review
