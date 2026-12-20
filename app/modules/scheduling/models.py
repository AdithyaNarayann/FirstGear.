from datetime import date, datetime, time
import enum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ShiftType(str, enum.Enum):
    MORNING = "morning"
    EVENING = "evening"
    CUSTOM = "custom"


class LeaveType(str, enum.Enum):
    CASUAL = "casual"
    SICK = "sick"
    EARNED = "earned"
    EMERGENCY = "emergency"
    OTHER = "other"


class LeaveStatus(str, enum.Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    CANCELLED = "cancelled"


class LessonSessionType(str, enum.Enum):
    DRIVING_LESSON = "driving_lesson"
    SIMULATOR_SESSION = "simulator_session"
    ROAD_SIGNS_CLASS = "road_signs_class"
    THEORY_CLASS = "theory_class"
    TRIAL_LESSON = "trial_lesson"
    RTO_TEST = "rto_test"


class LessonBookingStatus(str, enum.Enum):
    SCHEDULED = "scheduled"
    RESCHEDULED = "rescheduled"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED_EARLY = "cancelled_early"
    CANCELLED_LATE = "cancelled_late"
    NO_SHOW = "no_show"


class InstructorShift(Base):
    __tablename__ = "instructor_shifts"

    __table_args__ = (
        CheckConstraint("end_time > start_time", name="ck_shift_time_valid"),
        CheckConstraint(
            "day_of_week IS NULL OR (day_of_week >= 0 AND day_of_week <= 6)",
            name="ck_shift_weekday_valid",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    shift_type: Mapped[ShiftType] = mapped_column(
        Enum(
            ShiftType,
            name="shift_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    day_of_week: Mapped[int | None] = mapped_column(Integer, nullable=True)

    shift_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    start_time: Mapped[time] = mapped_column(nullable=False)

    end_time: Mapped[time] = mapped_column(nullable=False)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class InstructorLeave(Base):
    __tablename__ = "instructor_leaves"

    __table_args__ = (
        CheckConstraint("end_at > start_at", name="ck_leave_range_valid"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    instructor_id: Mapped[int] = mapped_column(
        ForeignKey("instructors.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    leave_type: Mapped[LeaveType] = mapped_column(
        Enum(
            LeaveType,
            name="leave_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    start_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    end_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    status: Mapped[LeaveStatus] = mapped_column(
        Enum(
            LeaveStatus,
            name="leave_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=LeaveStatus.APPROVED,
        nullable=False,
    )

    reason: Mapped[str] = mapped_column(Text, nullable=False)

    approved_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class SchoolHoliday(Base):
    __tablename__ = "school_holidays"

    id: Mapped[int] = mapped_column(primary_key=True)

    holiday_date: Mapped[date] = mapped_column(Date, unique=True, nullable=False)

    name: Mapped[str] = mapped_column(String(150), nullable=False)

    is_closed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Classroom(Base):
    """Physical classroom or theory room used for non-driving sessions."""

    __tablename__ = "classrooms"

    __table_args__ = (
        CheckConstraint("capacity > 0", name="ck_classroom_capacity_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    code: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    name: Mapped[str] = mapped_column(String(120), nullable=False)

    capacity: Mapped[int] = mapped_column(Integer, default=12, nullable=False)

    location: Mapped[str | None] = mapped_column(String(150), nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class LessonBooking(Base):
    __tablename__ = "lesson_bookings"

    __table_args__ = (
        CheckConstraint("end_time > start_time", name="ck_booking_range_valid"),
        CheckConstraint(
            "effective_start_time <= start_time",
            name="ck_booking_effective_start_valid",
        ),
        CheckConstraint(
            "pickup_buffer_minutes >= 0",
            name="ck_booking_pickup_buffer_nonneg",
        ),
        CheckConstraint(
            "NOT (vehicle_id IS NOT NULL AND classroom_id IS NOT NULL)",
            name="ck_booking_single_resource_kind",
        ),
        CheckConstraint(
            "classroom_id IS NULL OR session_type IN ('road_signs_class', 'theory_class')",
            name="ck_booking_classroom_session_type",
        ),
        ExcludeConstraint(
            ("instructor_id", "="),
            (text("tstzrange(effective_start_time, end_time, '[)')"), "&&"),
            name="excl_booking_instructor_overlap",
            using="gist",
            where=text(
                "instructor_id IS NOT NULL AND classroom_id IS NULL AND status IN ('scheduled', 'rescheduled', 'in_progress')"
            ),
        ),
        ExcludeConstraint(
            ("vehicle_id", "="),
            (text("tstzrange(effective_start_time, end_time, '[)')"), "&&"),
            name="excl_booking_vehicle_overlap",
            using="gist",
            where=text(
                "vehicle_id IS NOT NULL AND status IN ('scheduled', 'rescheduled', 'in_progress')"
            ),
        ),
        ExcludeConstraint(
            ("student_id", "="),
            (text("tstzrange(start_time, end_time, '[)')"), "&&"),
            name="excl_booking_student_overlap",
            using="gist",
            where=text(
                "student_id IS NOT NULL AND status IN ('scheduled', 'rescheduled', 'in_progress')"
            ),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    booking_number: Mapped[str] = mapped_column(
        String(40), unique=True, nullable=False, index=True
    )

    is_trial: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    lead_id: Mapped[int | None] = mapped_column(
        ForeignKey("leads.id"), nullable=True, index=True
    )

    student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id"), nullable=True, index=True
    )

    enrollment_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollments.id"), nullable=True, index=True
    )

    enrollment_component_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrollment_components.id"), nullable=True, index=True
    )

    session_type: Mapped[LessonSessionType] = mapped_column(
        Enum(
            LessonSessionType,
            name="lesson_session_type",
            values_callable=lambda e: [x.value for x in e],
        ),
        nullable=False,
    )

    instructor_id: Mapped[int | None] = mapped_column(
        ForeignKey("instructors.id"), nullable=True, index=True
    )

    vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id"), nullable=True, index=True
    )

    classroom_id: Mapped[int | None] = mapped_column(
        ForeignKey("classrooms.id"), nullable=True, index=True
    )

    pickup_buffer_minutes: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False
    )

    effective_start_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    start_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    end_time: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    status: Mapped[LessonBookingStatus] = mapped_column(
        Enum(
            LessonBookingStatus,
            name="lesson_booking_status",
            values_callable=lambda e: [x.value for x in e],
        ),
        default=LessonBookingStatus.SCHEDULED,
        nullable=False,
        index=True,
    )

    pickup_required: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    pickup_address: Mapped[str | None] = mapped_column(Text, nullable=True)

    preferred_instructor_gender: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )

    credit_consumed: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    credit_ledger_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("credit_ledger.id"), nullable=True
    )

    needs_reassignment: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancellation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    cancelled_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    created_by_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class LessonBookingEvent(Base):
    __tablename__ = "lesson_booking_events"

    id: Mapped[int] = mapped_column(primary_key=True)

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("lesson_bookings.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    event_type: Mapped[str] = mapped_column(String(60), nullable=False)

    actor_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )

    previous_start_time: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    previous_end_time: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    new_start_time: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    new_end_time: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    previous_instructor_id: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    new_instructor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    previous_vehicle_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    new_vehicle_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    previous_classroom_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    new_classroom_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
