from decimal import Decimal
import secrets

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.timezone import utc_now
from app.modules.assessments.models import (
    PracticeTestAnswer,
    PracticeTestAttempt,
    Question,
    QuestionCategory,
    TestAttemptStatus,
)
from app.modules.assessments.schemas import (
    AttemptCreateRequest,
    AttemptSubmitRequest,
)
from app.modules.identity.models import User, UserRole
from app.modules.lessons.models import LessonEvaluation
from app.modules.students.models import Student


def start_practice_attempt(
    db: Session, data: AttemptCreateRequest, actor_user: User
) -> dict:
    if actor_user.role == UserRole.STUDENT:
        student = db.scalar(
            select(Student).where(Student.user_id == actor_user.id)
        )
        if not student:
            raise HTTPException(404, "Student profile not found for this account")
        if data.student_id is not None and data.student_id != student.id:
            raise HTTPException(403, "You can only start tests for yourself")
    else:
        if data.student_id is None:
            raise HTTPException(422, "student_id is required")
        student = db.get(Student, data.student_id)
        if not student:
            raise HTTPException(404, "Student not found")

    if data.category_id is not None:
        category = db.get(QuestionCategory, data.category_id)
        if not category or not category.is_active:
            raise HTTPException(404, "Active question category not found")

    q_query = select(Question).where(Question.is_active.is_(True))
    if data.category_id is not None:
        q_query = q_query.where(Question.category_id == data.category_id)
    pool = db.scalars(q_query).all()
    if not pool:
        raise HTTPException(400, "No active questions available for this test")
    if len(pool) < data.question_count:
        raise HTTPException(
            400,
            (
                f"Only {len(pool)} active question(s) are available in the selected pool, "
                f"which is fewer than the requested {data.question_count} questions."
            ),
        )

    sample_size = data.question_count
    rng = secrets.SystemRandom()
    selected = rng.sample(list(pool), sample_size)
    question_ids = [q.id for q in selected]

    attempt = PracticeTestAttempt(
        student_id=student.id,
        category_id=data.category_id,
        question_ids=question_ids,
        total_questions=sample_size,
        pass_percentage=data.pass_percentage.quantize(Decimal("0.01")),
        status=TestAttemptStatus.IN_PROGRESS,
        started_at=utc_now(),
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)

    return {
        "attempt_id": attempt.id,
        "student_id": attempt.student_id,
        "category_id": attempt.category_id,
        "total_questions": attempt.total_questions,
        "pass_percentage": attempt.pass_percentage,
        "status": attempt.status,
        "started_at": attempt.started_at,
        "questions": selected,
    }


def submit_practice_attempt(
    db: Session,
    *,
    attempt_id: int,
    data: AttemptSubmitRequest,
    actor_user: User,
) -> dict:
    attempt = db.scalar(
        select(PracticeTestAttempt)
        .where(PracticeTestAttempt.id == attempt_id)
        .with_for_update()
    )
    if not attempt:
        raise HTTPException(404, "Practice test attempt not found")

    if actor_user.role == UserRole.STUDENT:
        student = db.get(Student, attempt.student_id)
        if not student or student.user_id != actor_user.id:
            raise HTTPException(403, "You can only submit your own test attempt")

    if attempt.status == TestAttemptStatus.SUBMITTED:
        raise HTTPException(409, "Test attempt has already been submitted")

    expected_ids = set(attempt.question_ids)
    submitted_map: dict[int, str] = {}
    for ans in data.answers:
        if ans.question_id not in expected_ids:
            raise HTTPException(
                422, f"Question {ans.question_id} is not part of this test attempt"
            )
        if ans.question_id in submitted_map:
            raise HTTPException(
                422, f"Duplicate answer for question {ans.question_id}"
            )
        submitted_map[ans.question_id] = ans.selected_option.strip().upper()

    questions = db.scalars(
        select(Question).where(Question.id.in_(attempt.question_ids))
    ).all()
    q_map = {q.id: q for q in questions}

    now = utc_now()
    score_count = 0
    breakdown = []

    for qid in attempt.question_ids:
        q = q_map[qid]
        selected_opt = submitted_map.get(qid)
        is_correct = (
            selected_opt is not None
            and selected_opt == q.correct_option.strip().upper()
        )
        if is_correct:
            score_count += 1
        if selected_opt is not None:
            db.add(
                PracticeTestAnswer(
                    attempt_id=attempt.id,
                    question_id=qid,
                    selected_option=selected_opt,
                    is_correct=is_correct,
                    answered_at=now,
                )
            )
        breakdown.append(
            {
                "question_id": q.id,
                "prompt": q.prompt,
                "selected_option": selected_opt,
                "correct_option": q.correct_option,
                "is_correct": is_correct,
                "explanation": q.explanation,
            }
        )

    pct = (
        (Decimal(score_count) / Decimal(attempt.total_questions)) * Decimal("100.00")
    ).quantize(Decimal("0.01"))
    passed = pct >= attempt.pass_percentage

    attempt.score_count = score_count
    attempt.score_percentage = pct
    attempt.passed = passed
    attempt.status = TestAttemptStatus.SUBMITTED
    attempt.submitted_at = now

    db.commit()
    db.refresh(attempt)
    return {
        "attempt_id": attempt.id,
        "student_id": attempt.student_id,
        "category_id": attempt.category_id,
        "total_questions": attempt.total_questions,
        "pass_percentage": attempt.pass_percentage,
        "score_count": attempt.score_count,
        "score_percentage": attempt.score_percentage,
        "passed": attempt.passed,
        "status": attempt.status,
        "started_at": attempt.started_at,
        "submitted_at": attempt.submitted_at,
        "breakdown": breakdown,
    }


def get_attempt_detail(
    db: Session, *, attempt_id: int, actor_user: User
) -> dict:
    from app.modules.students.service import assert_student_progress_access

    attempt = db.get(PracticeTestAttempt, attempt_id)
    if not attempt:
        raise HTTPException(404, "Practice test attempt not found")

    assert_student_progress_access(db, attempt.student_id, actor_user)

    if attempt.status == TestAttemptStatus.IN_PROGRESS:
        questions = db.scalars(
            select(Question).where(Question.id.in_(attempt.question_ids))
        ).all()
        q_map = {q.id: q for q in questions}
        ordered = [q_map[qid] for qid in attempt.question_ids if qid in q_map]
        return {
            "attempt_id": attempt.id,
            "student_id": attempt.student_id,
            "category_id": attempt.category_id,
            "total_questions": attempt.total_questions,
            "pass_percentage": attempt.pass_percentage,
            "status": attempt.status,
            "started_at": attempt.started_at,
            "questions": ordered,
        }

    answers = db.scalars(
        select(PracticeTestAnswer).where(PracticeTestAnswer.attempt_id == attempt.id)
    ).all()
    ans_map = {a.question_id: a for a in answers}
    questions = db.scalars(
        select(Question).where(Question.id.in_(attempt.question_ids))
    ).all()
    q_map = {q.id: q for q in questions}

    breakdown = []
    for qid in attempt.question_ids:
        q = q_map.get(qid)
        if not q:
            continue
        ans = ans_map.get(qid)
        breakdown.append(
            {
                "question_id": q.id,
                "prompt": q.prompt,
                "selected_option": ans.selected_option if ans else None,
                "correct_option": q.correct_option,
                "is_correct": ans.is_correct if ans else False,
                "explanation": q.explanation,
            }
        )

    return {
        "attempt_id": attempt.id,
        "student_id": attempt.student_id,
        "category_id": attempt.category_id,
        "total_questions": attempt.total_questions,
        "pass_percentage": attempt.pass_percentage,
        "score_count": attempt.score_count,
        "score_percentage": attempt.score_percentage,
        "passed": attempt.passed,
        "status": attempt.status,
        "started_at": attempt.started_at,
        "submitted_at": attempt.submitted_at,
        "breakdown": breakdown,
    }


def compute_student_readiness(db: Session, student_id: int) -> dict:
    attempts = db.scalars(
        select(PracticeTestAttempt)
        .where(
            PracticeTestAttempt.student_id == student_id,
            PracticeTestAttempt.status == TestAttemptStatus.SUBMITTED,
        )
        .order_by(PracticeTestAttempt.submitted_at.desc())
    ).all()

    passed_count = sum(1 for a in attempts if a.passed)
    latest_score = attempts[0].score_percentage if attempts else None
    best_score = (
        max((a.score_percentage for a in attempts if a.score_percentage is not None), default=None)
    )

    evals = db.scalars(
        select(LessonEvaluation).where(LessonEvaluation.student_id == student_id)
    ).all()
    avg_practical = (
        round(sum(e.overall_rating for e in evals) / len(evals), 2) if evals else None
    )

    ready_theory = passed_count >= 1
    ready_driving = ready_theory and len(evals) >= 1 and (avg_practical or 0) >= 3.5

    notes = []
    if not ready_theory:
        notes.append("Complete and pass at least one road-signs/rules practice test.")
    if len(evals) == 0:
        notes.append("No completed practical lesson evaluations recorded yet.")
    elif (avg_practical or 0) < 3.5:
        notes.append("Practical driving rating below recommended 3.5/5 readiness threshold.")
    if ready_driving:
        notes.append("Learner meets theory and practical readiness benchmarks.")

    return {
        "student_id": student_id,
        "theory_attempts_count": len(attempts),
        "theory_passed_count": passed_count,
        "latest_theory_score_percent": latest_score,
        "best_theory_score_percent": best_score,
        "practical_evaluations_count": len(evals),
        "practical_average_rating": avg_practical,
        "is_ready_for_learners_test": ready_theory,
        "is_ready_for_driving_test": ready_driving,
        "readiness_notes": notes,
    }


def list_readiness_cohort(
    db: Session,
    *,
    ready_only: bool | None = None,
    q: str | None = None,
    limit: int = 100,
) -> list[dict]:
    from sqlalchemy import or_
    from app.modules.students.models import Student

    query = select(Student).where(Student.is_active.is_(True))
    if q and q.strip():
        pat = f"%{q.strip()}%"
        query = query.where(
            or_(Student.full_name.ilike(pat), Student.phone.ilike(pat))
        )
    students = db.scalars(
        query.order_by(Student.created_at.desc(), Student.id.desc()).limit(limit)
    ).all()

    results: list[dict] = []
    for s in students:
        summary = compute_student_readiness(db, s.id)
        if ready_only is True and not summary["is_ready_for_driving_test"]:
            continue
        if ready_only is False and summary["is_ready_for_driving_test"]:
            continue
        results.append(
            {
                **summary,
                "student_name": s.full_name,
                "student_phone": s.phone,
                "licence_status": s.licence_status.value,
            }
        )
    return results
