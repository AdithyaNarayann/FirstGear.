# Database Architecture — FirstGear Driving School

## Overview

- **Engine**: PostgreSQL 16 (with `btree_gist` extension)
- **ORM / Migrations**: Synchronous SQLAlchemy 2.x with single declarative `Base` (`app/db/base.py`) and central model registry (`app/db/models.py`) imported by Alembic (`migrations/env.py`).
- **Timestamps**: All timestamps are `TIMESTAMPTZ` (`DateTime(timezone=True)`), evaluated against configured `BUSINESS_TIMEZONE` (`Asia/Kolkata`) for operating windows and calendar boundaries.
- **Monetary Types**: All amounts use `NUMERIC(12, 2)` and Python `Decimal` with `ROUND_HALF_UP`.

## Domain Tables & Key Integrity Guarantees

### 1. Identity & Security (`users`, `audit_logs`)
- `users`: unique `email`, `user_role` enum (`admin`, `receptionist`, `instructor`, `student`, `parent`), `is_active`, Argon2 password hash.
- `audit_logs`: append-only table tracking `actor_user_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `previous_values` (JSONB), `new_values` (JSONB), `request_id`, `ip_address`, `created_at`.

### 2. Admissions & Learners (`leads`, `lead_follow_ups`, `students`, `guardians`, `student_guardians`)
- `leads` tracks enquiry source, vehicle interest, preferred schedule, assigned staff, trial status/result, and `converted_at`.
- `students.lead_id` is unique (nullable for direct registration, preserving 1:1 traceability when converted from a lead).
- `students` enforces `ck_student_dob_not_future` plus age validation in service layer (`>=16` two-wheeler, `>=18` car).
- `student_guardians` enforces `uq_student_guardian (student_id, guardian_id)` and stores `is_primary`, `can_view_progress`, and `can_receive_notifications`.

### 3. Courses, Enrolments & Credit Ledger (`courses`, `course_components`, `enrollments`, `enrollment_components`, `credit_ledger`, `extra_lesson_purchases`)
- `enrollments` and `enrollment_components` snapshot catalogue names, prices, durations, and quantities at purchase time so later catalogue edits never alter historical enrolments.
- `credit_ledger` stores signed `delta` transactions (`ck_credit_delta_nonzero`) with unique `idempotency_key`.
- Database trigger `trg_credit_ledger_nonnegative` (`AFTER INSERT OR UPDATE`) locks the `enrollment_components` row and verifies `SUM(delta) >= 0`, raising PostgreSQL `check_violation` if any operation attempts to create a negative balance.

### 4. Instructors & Fleet (`instructors`, `instructor_vehicle_categories`, `vehicles`, `vehicle_availability_blocks`, `vehicle_maintenance_records`, `vehicle_fuel_logs`, `traffic_fines`, `vehicle_expenses`)
- `instructors` links 1:1 to `users` and supports `hourly` or `per_lesson` compensation models.
- `vehicles` enforces unique `registration_number`, `odometer_km >= 0`, and tracks insurance, RC, PUC, fitness, and service due dates.
- `traffic_fines` stores auto-attributed `attributed_lesson_id`, `attributed_instructor_id`, and `attributed_student_id` from the overlapping booking window.
- `vehicle_expenses` unifies fuel, servicing, repair, insurance, maintenance, and paid fine costs with unique source links (`fuel_log_id`, `maintenance_record_id`, `traffic_fine_id`) to prevent double-counting.

### 5. Shifts & Concurrency-Safe Scheduling (`instructor_shifts`, `instructor_leaves`, `school_holidays`, `lesson_bookings`, `lesson_booking_events`)
- `lesson_bookings` enforces `end_time > start_time` and three partial **PostgreSQL GiST Exclusion Constraints** using half-open `[start_time, end_time)` ranges (`tstzrange(start_time, end_time, '[)')`) for active statuses (`'scheduled'`, `'rescheduled'`, `'in_progress'`):
  - `excl_booking_instructor_overlap` (`instructor_id`, `tstzrange`)
  - `excl_booking_vehicle_overlap` (`vehicle_id`, `tstzrange`)
  - `excl_booking_student_overlap` (`student_id`, `tstzrange`)
- `lesson_booking_events` records every booking creation, reschedule, breakdown vehicle swap, completion, and cancellation.

### 6. Progress, Assessments, Licensing & Documents
- `driving_skills`, `lesson_evaluations` (unique `booking_id`), `skill_progress_records` (append-only skill history across instructors), `course_reviews`.
- `question_categories`, `questions`, `practice_test_attempts`, `practice_test_answers` (unique `(attempt_id, question_id)`).
- `licence_cases`, `rto_test_attempts` (enforces 30-day LL eligibility, 6-month expiry, retest wait period, practised vehicle assignment).
- `documents` (stores metadata + SHA-256 checksum; binary files isolated on disk behind authenticated download API).

### 7. Finance, Payroll & Notifications
- `invoices`, `invoice_line_items` (enforces `ck_govt_fee_nontaxable` so government RTO fees cannot be taxed), `payments` (unique `idempotency_key`), `refunds` (unique `idempotency_key`).
- `instructor_payrolls` (partial unique index `uq_payroll_active_period` on `(instructor_id, period_start, period_end) WHERE status != 'cancelled'`) and `payroll_lesson_items` (unique `booking_id` prevents double-paying any lesson).
- `notification_outbox` (durable outbox with `idempotency_key`, `attempts`, `max_attempts`, `last_error`, `scheduled_for`).
