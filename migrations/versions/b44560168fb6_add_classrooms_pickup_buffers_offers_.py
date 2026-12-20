"""add classrooms pickup buffers offers guardian perms maint fields

Revision ID: b44560168fb6
Revises: b70b0b418ac1
Create Date: 2026-12-20 00:25:22.564362

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b44560168fb6'
down_revision: Union[str, Sequence[str], None] = 'b70b0b418ac1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE notification_status ADD VALUE IF NOT EXISTS 'processing'")
        op.execute(
            "ALTER TYPE notification_status ADD VALUE IF NOT EXISTS 'retry_scheduled'"
        )

    op.create_table(
        "classrooms",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("capacity", sa.Integer(), nullable=False),
        sa.Column("location", sa.String(length=150), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("capacity > 0", name="ck_classroom_capacity_positive"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_classrooms_code"), "classrooms", ["code"], unique=True)

    op.create_table(
        "course_offers",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("source_enrollment_id", sa.Integer(), nullable=True),
        sa.Column("source_licence_case_id", sa.Integer(), nullable=True),
        sa.Column("recommended_course_id", sa.Integer(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "offered",
                "accepted",
                "declined",
                "expired",
                "converted",
                name="course_offer_status",
            ),
            nullable=False,
        ),
        sa.Column("offer_message", sa.Text(), nullable=True),
        sa.Column("staff_follow_up_notes", sa.Text(), nullable=True),
        sa.Column("offered_by_id", sa.Integer(), nullable=True),
        sa.Column("responded_by_id", sa.Integer(), nullable=True),
        sa.Column("converted_enrollment_id", sa.Integer(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["converted_enrollment_id"], ["enrollments.id"]),
        sa.ForeignKeyConstraint(["offered_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["recommended_course_id"], ["courses.id"]),
        sa.ForeignKeyConstraint(["responded_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["source_enrollment_id"], ["enrollments.id"]),
        sa.ForeignKeyConstraint(["source_licence_case_id"], ["licence_cases.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_course_offers_recommended_course_id"),
        "course_offers",
        ["recommended_course_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_course_offers_source_enrollment_id"),
        "course_offers",
        ["source_enrollment_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_course_offers_student_id"),
        "course_offers",
        ["student_id"],
        unique=False,
    )
    op.create_index(
        "uq_active_course_offer_per_student_course",
        "course_offers",
        ["student_id", "recommended_course_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('offered', 'accepted')"),
    )

    op.add_column(
        "courses",
        sa.Column(
            "included_govt_fee_amount",
            sa.Numeric(precision=12, scale=2),
            server_default=sa.text("0.00"),
            nullable=False,
        ),
    )
    op.alter_column("courses", "included_govt_fee_amount", server_default=None)
    op.create_check_constraint(
        "ck_course_included_govt_fee_valid",
        "courses",
        "included_govt_fee_amount >= 0 AND included_govt_fee_amount <= price",
    )

    op.add_column(
        "documents", sa.Column("signer_name", sa.String(length=150), nullable=True)
    )
    op.add_column(
        "documents", sa.Column("terms_version", sa.String(length=40), nullable=True)
    )
    op.add_column(
        "documents", sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "documents",
        sa.Column("signature_channel", sa.String(length=40), nullable=True),
    )

    op.add_column(
        "enrollments",
        sa.Column(
            "included_govt_fee_snapshot",
            sa.Numeric(precision=12, scale=2),
            server_default=sa.text("0.00"),
            nullable=False,
        ),
    )
    op.alter_column("enrollments", "included_govt_fee_snapshot", server_default=None)

    op.add_column(
        "lesson_booking_events",
        sa.Column("previous_classroom_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "lesson_booking_events",
        sa.Column("new_classroom_id", sa.Integer(), nullable=True),
    )

    op.add_column(
        "lesson_bookings", sa.Column("classroom_id", sa.Integer(), nullable=True)
    )
    op.add_column(
        "lesson_bookings",
        sa.Column(
            "pickup_buffer_minutes",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
    )
    op.alter_column("lesson_bookings", "pickup_buffer_minutes", server_default=None)
    op.add_column(
        "lesson_bookings",
        sa.Column("effective_start_time", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        "UPDATE lesson_bookings SET effective_start_time = start_time WHERE effective_start_time IS NULL"
    )
    op.alter_column("lesson_bookings", "effective_start_time", nullable=False)
    op.create_index(
        op.f("ix_lesson_bookings_classroom_id"),
        "lesson_bookings",
        ["classroom_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_lesson_bookings_effective_start_time"),
        "lesson_bookings",
        ["effective_start_time"],
        unique=False,
    )
    op.create_foreign_key(
        "fk_lesson_bookings_classroom_id",
        "lesson_bookings",
        "classrooms",
        ["classroom_id"],
        ["id"],
    )
    op.create_check_constraint(
        "ck_booking_effective_start_valid",
        "lesson_bookings",
        "effective_start_time <= start_time",
    )
    op.create_check_constraint(
        "ck_booking_pickup_buffer_nonneg",
        "lesson_bookings",
        "pickup_buffer_minutes >= 0",
    )
    op.create_check_constraint(
        "ck_booking_single_resource_kind",
        "lesson_bookings",
        "NOT (vehicle_id IS NOT NULL AND classroom_id IS NOT NULL)",
    )
    op.create_check_constraint(
        "ck_booking_classroom_session_type",
        "lesson_bookings",
        "classroom_id IS NULL OR session_type IN ('road_signs_class', 'theory_class')",
    )

    op.execute(
        "ALTER TABLE lesson_bookings DROP CONSTRAINT IF EXISTS excl_booking_instructor_overlap"
    )
    op.execute(
        """
        ALTER TABLE lesson_bookings
        ADD CONSTRAINT excl_booking_instructor_overlap
        EXCLUDE USING gist (
            instructor_id WITH =,
            tstzrange(effective_start_time, end_time, '[)') WITH &&
        )
        WHERE (
            instructor_id IS NOT NULL
            AND classroom_id IS NULL
            AND status IN ('scheduled', 'rescheduled', 'in_progress')
        )
        """
    )
    op.execute(
        "ALTER TABLE lesson_bookings DROP CONSTRAINT IF EXISTS excl_booking_vehicle_overlap"
    )
    op.execute(
        """
        ALTER TABLE lesson_bookings
        ADD CONSTRAINT excl_booking_vehicle_overlap
        EXCLUDE USING gist (
            vehicle_id WITH =,
            tstzrange(effective_start_time, end_time, '[)') WITH &&
        )
        WHERE (
            vehicle_id IS NOT NULL
            AND status IN ('scheduled', 'rescheduled', 'in_progress')
        )
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION fn_lesson_booking_resource_integrity()
        RETURNS TRIGGER AS $$
        DECLARE
            v_capacity INTEGER;
            v_enrolled_count INTEGER;
        BEGIN
            IF NEW.status NOT IN ('scheduled', 'rescheduled', 'in_progress') THEN
                RETURN NEW;
            END IF;

            IF NEW.instructor_id IS NOT NULL THEN
                PERFORM pg_advisory_xact_lock(7101, NEW.instructor_id);
                IF NEW.classroom_id IS NULL THEN
                    IF EXISTS (
                        SELECT 1 FROM lesson_bookings lb
                        WHERE lb.id IS DISTINCT FROM NEW.id
                          AND lb.instructor_id = NEW.instructor_id
                          AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                          AND tstzrange(lb.effective_start_time, lb.end_time, '[)') && tstzrange(NEW.effective_start_time, NEW.end_time, '[)')
                    ) THEN
                        RAISE EXCEPTION 'Instructor has an overlapping scheduled session' USING ERRCODE = '23P01';
                    END IF;
                ELSE
                    IF EXISTS (
                        SELECT 1 FROM lesson_bookings lb
                        WHERE lb.id IS DISTINCT FROM NEW.id
                          AND lb.instructor_id = NEW.instructor_id
                          AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                          AND tstzrange(lb.effective_start_time, lb.end_time, '[)') && tstzrange(NEW.effective_start_time, NEW.end_time, '[)')
                          AND NOT (
                              lb.classroom_id IS NOT DISTINCT FROM NEW.classroom_id
                              AND lb.session_type = NEW.session_type
                              AND lb.start_time = NEW.start_time
                              AND lb.end_time = NEW.end_time
                          )
                    ) THEN
                        RAISE EXCEPTION 'Instructor is unavailable for another conflicting session' USING ERRCODE = '23P01';
                    END IF;
                END IF;
            END IF;

            IF NEW.classroom_id IS NOT NULL THEN
                PERFORM pg_advisory_xact_lock(7102, NEW.classroom_id);
                SELECT capacity INTO v_capacity FROM classrooms WHERE id = NEW.classroom_id;
                IF v_capacity IS NULL THEN
                    RAISE EXCEPTION 'Classroom not found' USING ERRCODE = '23503';
                END IF;

                IF EXISTS (
                    SELECT 1 FROM lesson_bookings lb
                    WHERE lb.id IS DISTINCT FROM NEW.id
                      AND lb.classroom_id = NEW.classroom_id
                      AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                      AND tstzrange(lb.start_time, lb.end_time, '[)') && tstzrange(NEW.start_time, NEW.end_time, '[)')
                      AND (
                          lb.session_type IS DISTINCT FROM NEW.session_type
                          OR lb.start_time IS DISTINCT FROM NEW.start_time
                          OR lb.end_time IS DISTINCT FROM NEW.end_time
                          OR lb.instructor_id IS DISTINCT FROM NEW.instructor_id
                      )
                ) THEN
                    RAISE EXCEPTION 'Classroom is reserved for a different overlapping session' USING ERRCODE = '23P01';
                END IF;

                SELECT COUNT(*) INTO v_enrolled_count
                FROM lesson_bookings lb
                WHERE lb.id IS DISTINCT FROM NEW.id
                  AND lb.classroom_id = NEW.classroom_id
                  AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                  AND tstzrange(lb.start_time, lb.end_time, '[)') && tstzrange(NEW.start_time, NEW.end_time, '[)');

                IF v_enrolled_count + 1 > v_capacity THEN
                    RAISE EXCEPTION 'Classroom capacity exceeded' USING ERRCODE = '23P01';
                END IF;
            END IF;

            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_lesson_booking_resource_integrity ON lesson_bookings"
    )
    op.execute(
        """
        CREATE TRIGGER trg_lesson_booking_resource_integrity
        BEFORE INSERT OR UPDATE ON lesson_bookings
        FOR EACH ROW
        EXECUTE FUNCTION fn_lesson_booking_resource_integrity()
        """
    )

    op.add_column(
        "student_guardians",
        sa.Column(
            "can_view_payments",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.alter_column("student_guardians", "can_view_payments", server_default=None)
    op.add_column(
        "student_guardians",
        sa.Column(
            "can_view_bookings",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
        ),
    )
    op.alter_column("student_guardians", "can_view_bookings", server_default=None)
    op.add_column(
        "student_guardians",
        sa.Column(
            "can_view_documents",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.alter_column("student_guardians", "can_view_documents", server_default=None)

    op.add_column(
        "vehicle_maintenance_records",
        sa.Column("scheduled_start_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "vehicle_maintenance_records",
        sa.Column("scheduled_end_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "vehicle_maintenance_records",
        sa.Column(
            "estimated_cost",
            sa.Numeric(precision=12, scale=2),
            server_default=sa.text("0.00"),
            nullable=False,
        ),
    )
    op.alter_column("vehicle_maintenance_records", "estimated_cost", server_default=None)
    op.add_column(
        "vehicle_maintenance_records",
        sa.Column("completion_notes", sa.Text(), nullable=True),
    )
    op.add_column(
        "vehicle_maintenance_records",
        sa.Column("receipt_document_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "vehicle_maintenance_records",
        sa.Column("availability_block_id", sa.Integer(), nullable=True),
    )
    op.create_foreign_key(
        "fk_vehicle_maintenance_receipt_doc",
        "vehicle_maintenance_records",
        "documents",
        ["receipt_document_id"],
        ["id"],
    )
    op.create_foreign_key(
        "fk_vehicle_maintenance_avail_block",
        "vehicle_maintenance_records",
        "vehicle_availability_blocks",
        ["availability_block_id"],
        ["id"],
    )
    op.create_check_constraint(
        "ck_maintenance_estimated_cost_nonneg",
        "vehicle_maintenance_records",
        "estimated_cost >= 0",
    )
    op.create_check_constraint(
        "ck_maintenance_schedule_range_valid",
        "vehicle_maintenance_records",
        "scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR scheduled_end_at > scheduled_start_at",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "ck_maintenance_schedule_range_valid",
        "vehicle_maintenance_records",
        type_="check",
    )
    op.drop_constraint(
        "ck_maintenance_estimated_cost_nonneg",
        "vehicle_maintenance_records",
        type_="check",
    )
    op.drop_constraint(
        "fk_vehicle_maintenance_avail_block",
        "vehicle_maintenance_records",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_vehicle_maintenance_receipt_doc",
        "vehicle_maintenance_records",
        type_="foreignkey",
    )
    op.drop_column("vehicle_maintenance_records", "availability_block_id")
    op.drop_column("vehicle_maintenance_records", "receipt_document_id")
    op.drop_column("vehicle_maintenance_records", "completion_notes")
    op.drop_column("vehicle_maintenance_records", "estimated_cost")
    op.drop_column("vehicle_maintenance_records", "scheduled_end_at")
    op.drop_column("vehicle_maintenance_records", "scheduled_start_at")

    op.drop_column("student_guardians", "can_view_documents")
    op.drop_column("student_guardians", "can_view_bookings")
    op.drop_column("student_guardians", "can_view_payments")

    op.execute(
        "DROP TRIGGER IF EXISTS trg_lesson_booking_resource_integrity ON lesson_bookings"
    )
    op.execute("DROP FUNCTION IF EXISTS fn_lesson_booking_resource_integrity()")
    op.execute(
        "ALTER TABLE lesson_bookings DROP CONSTRAINT IF EXISTS excl_booking_vehicle_overlap"
    )
    op.execute(
        """
        ALTER TABLE lesson_bookings
        ADD CONSTRAINT excl_booking_vehicle_overlap
        EXCLUDE USING gist (
            vehicle_id WITH =,
            tstzrange(start_time, end_time, '[)') WITH &&
        )
        WHERE (vehicle_id IS NOT NULL AND status IN ('scheduled', 'rescheduled', 'in_progress'))
        """
    )
    op.execute(
        "ALTER TABLE lesson_bookings DROP CONSTRAINT IF EXISTS excl_booking_instructor_overlap"
    )
    op.execute(
        """
        ALTER TABLE lesson_bookings
        ADD CONSTRAINT excl_booking_instructor_overlap
        EXCLUDE USING gist (
            instructor_id WITH =,
            tstzrange(start_time, end_time, '[)') WITH &&
        )
        WHERE (instructor_id IS NOT NULL AND status IN ('scheduled', 'rescheduled', 'in_progress'))
        """
    )
    op.drop_constraint(
        "ck_booking_classroom_session_type", "lesson_bookings", type_="check"
    )
    op.drop_constraint(
        "ck_booking_single_resource_kind", "lesson_bookings", type_="check"
    )
    op.drop_constraint(
        "ck_booking_pickup_buffer_nonneg", "lesson_bookings", type_="check"
    )
    op.drop_constraint(
        "ck_booking_effective_start_valid", "lesson_bookings", type_="check"
    )
    op.drop_constraint(
        "fk_lesson_bookings_classroom_id", "lesson_bookings", type_="foreignkey"
    )
    op.drop_index(
        op.f("ix_lesson_bookings_effective_start_time"), table_name="lesson_bookings"
    )
    op.drop_index(op.f("ix_lesson_bookings_classroom_id"), table_name="lesson_bookings")
    op.drop_column("lesson_bookings", "effective_start_time")
    op.drop_column("lesson_bookings", "pickup_buffer_minutes")
    op.drop_column("lesson_bookings", "classroom_id")
    op.drop_column("lesson_booking_events", "new_classroom_id")
    op.drop_column("lesson_booking_events", "previous_classroom_id")

    op.drop_column("enrollments", "included_govt_fee_snapshot")
    op.drop_column("documents", "signature_channel")
    op.drop_column("documents", "signed_at")
    op.drop_column("documents", "terms_version")
    op.drop_column("documents", "signer_name")
    op.drop_constraint("ck_course_included_govt_fee_valid", "courses", type_="check")
    op.drop_column("courses", "included_govt_fee_amount")

    op.drop_index(
        "uq_active_course_offer_per_student_course",
        table_name="course_offers",
        postgresql_where=sa.text("status IN ('offered', 'accepted')"),
    )
    op.drop_index(op.f("ix_course_offers_student_id"), table_name="course_offers")
    op.drop_index(
        op.f("ix_course_offers_source_enrollment_id"), table_name="course_offers"
    )
    op.drop_index(
        op.f("ix_course_offers_recommended_course_id"), table_name="course_offers"
    )
    op.drop_table("course_offers")
    sa.Enum(name="course_offer_status").drop(op.get_bind(), checkfirst=True)
    op.drop_index(op.f("ix_classrooms_code"), table_name="classrooms")
    op.drop_table("classrooms")
