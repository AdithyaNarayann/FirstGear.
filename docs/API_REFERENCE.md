# API Reference — FirstGear Driving School API (`/api/v1`)

Interactive OpenAPI documentation is available at `/docs` (Swagger UI) and `/openapi.json`.

## Health & System
- `GET /health` — Service health and configured business timezone.
- `GET /db-check` — Verifies database connectivity (`SELECT 1`).

## Authentication & Users (`/api/v1/auth`, `/api/v1/users`)
- `POST /api/v1/auth/register` — Public registration restricted to `student` and `parent` roles.
- `POST /api/v1/auth/login` — Email/password login returning JWT Bearer token (rate-limited).
- `GET /api/v1/auth/me` — Current authenticated user profile.
- `POST /api/v1/auth/change-password` — Change authenticated user's password.
- `POST /api/v1/users/` — `[ADMIN]` Create any staff/user account.
- `GET /api/v1/users/`, `GET /api/v1/users/{user_id}` — `[ADMIN]` List/inspect users.
- `PATCH /api/v1/users/{user_id}/role`, `PATCH /api/v1/users/{user_id}/status` — `[ADMIN]` Role & activation management (audited).

## Enquiries (`/api/v1/enquiries`)
- `POST /api/v1/enquiries/` — Create lead (phone/walk_in/whatsapp, duplicate active guard).
- `GET /api/v1/enquiries/` — Search, filter, paginate enquiries.
- `GET /api/v1/enquiries/metrics` — Enquiry counts & conversion rate.
- `GET /api/v1/enquiries/{lead_id}`, `PATCH /api/v1/enquiries/{lead_id}`, `PATCH /api/v1/enquiries/{lead_id}/status`.
- `POST /api/v1/enquiries/{lead_id}/follow-ups`, `GET /api/v1/enquiries/{lead_id}/follow-ups`.
- `POST /api/v1/enquiries/{lead_id}/trial-lesson` — Schedule trial lesson via scheduling engine.
- `POST /api/v1/enquiries/{lead_id}/trial-result` — Record trial completion/result.
- `POST /api/v1/enquiries/{lead_id}/convert` — Atomic conversion to `Student` (backfills trial booking `student_id`).

## Students & Guardians (`/api/v1/students`)
- `POST /api/v1/students/` — Direct student registration with DOB eligibility checks.
- `GET /api/v1/students/`, `GET /api/v1/students/{student_id}`, `PATCH /api/v1/students/{student_id}` — Role/resource-scoped student access.
- `GET /api/v1/students/{student_id}/eligibility` — Age eligibility for two-wheeler vs car.
- `GET /api/v1/students/{student_id}/history` — Unified learner history (enrolments, lessons, progress, invoices, payments, licences, documents).
- `POST /api/v1/students/{student_id}/account` — `[ADMIN]` Link `student` user account (email-verified).
- `POST/GET/PATCH/DELETE /api/v1/students/{student_id}/guardians` — Manage guardians & `can_view_progress` / `can_receive_notifications` flags.

## Courses & Enrolments (`/api/v1/courses`, `/api/v1/enrollments`)
- `GET /api/v1/courses/`, `GET /api/v1/courses/{course_id}`, `POST /api/v1/courses/`, `PATCH /api/v1/courses/{course_id}`
- `POST/PATCH/DELETE /api/v1/courses/{course_id}/components`
- `POST/GET /api/v1/enrollments/`, `GET /api/v1/enrollments/{enrollment_id}`
- `POST /api/v1/enrollments/{enrollment_id}/activate` — `[ADMIN]` Requires payment threshold met (or explicit audited override).
- `POST /api/v1/enrollments/{enrollment_id}/complete`, `POST /api/v1/enrollments/{enrollment_id}/cancel`
- `GET /api/v1/enrollments/{enrollment_id}/credits`, `GET /api/v1/enrollments/{enrollment_id}/credits/ledger`, `POST /api/v1/enrollments/{enrollment_id}/credits/adjust`
- `POST/GET /api/v1/enrollments/{enrollment_id}/extra-lessons`

## Instructors (`/api/v1/instructors`)
- `POST /api/v1/instructors/`, `GET /api/v1/instructors/`, `GET /api/v1/instructors/me`
- `GET/PATCH /api/v1/instructors/{instructor_id}`, `POST /api/v1/instructors/{instructor_id}/deactivate`
- `PUT /api/v1/instructors/{instructor_id}/categories`
- `GET /api/v1/instructors/{instructor_id}/lessons`, `GET /api/v1/instructors/{instructor_id}/teaching-hours`

## Fleet & Vehicle Expenses (`/api/v1/fleet`)
- `POST/GET /api/v1/fleet/vehicles`, `GET/PATCH /api/v1/fleet/vehicles/{vehicle_id}`
- `POST /api/v1/fleet/vehicles/{vehicle_id}/availability-blocks`
- `POST/GET /api/v1/fleet/vehicles/{vehicle_id}/maintenance`, `POST /api/v1/fleet/maintenance/{maintenance_id}/complete`
- `POST /api/v1/fleet/vehicles/{vehicle_id}/breakdown` — Marks breakdown, auto-reassigns or flags upcoming lessons + notifies.
- `POST/GET /api/v1/fleet/vehicles/{vehicle_id}/fuel`
- `POST /api/v1/fleet/vehicles/{vehicle_id}/fines`, `GET /api/v1/fleet/fines`, `POST /api/v1/fleet/fines/{fine_id}/pay`
- `POST /api/v1/fleet/vehicles/{vehicle_id}/expenses`, `GET /api/v1/fleet/expenses`
- `GET /api/v1/fleet/alerts/expiries`, `GET /api/v1/fleet/operating-costs`, `GET /api/v1/fleet/vehicles/{vehicle_id}/operating-costs`

## Shifts & Lesson Scheduling (`/api/v1/scheduling`)
- `POST/GET /api/v1/scheduling/shifts`, `POST/GET /api/v1/scheduling/leaves`, `POST/GET /api/v1/scheduling/holidays`
- `GET /api/v1/scheduling/available-slots`
- `POST/GET /api/v1/scheduling/bookings`, `GET /api/v1/scheduling/bookings/{booking_id}`, `GET /api/v1/scheduling/bookings/{booking_id}/events`
- `PATCH /api/v1/scheduling/bookings/{booking_id}/reschedule`
- `POST /api/v1/scheduling/bookings/{booking_id}/cancel` — Enforces 3-hour cutoff credit rule.

## Lessons, Progress & Reviews (`/api/v1/lessons`)
- `GET/POST /api/v1/lessons/skills`
- `POST /api/v1/lessons/bookings/{booking_id}/complete`, `POST /api/v1/lessons/bookings/{booking_id}/no-show`
- `GET /api/v1/lessons/students/{student_id}/progress`
- `GET /api/v1/lessons/reviews`, `POST /api/v1/lessons/reviews/{review_id}/submit`

## Theory & Practice Tests (`/api/v1/assessments`)
- `GET/POST /api/v1/assessments/categories`, `POST/GET/PATCH /api/v1/assessments/questions`
- `POST /api/v1/assessments/attempts`, `POST /api/v1/assessments/attempts/{attempt_id}/submit`, `GET /api/v1/assessments/attempts/{attempt_id}`
- `GET /api/v1/assessments/students/{student_id}/attempts`, `GET /api/v1/assessments/students/{student_id}/readiness`

## Licensing & RTO (`/api/v1/licensing`)
- `POST/GET /api/v1/licensing/cases`, `GET /api/v1/licensing/cases/{case_id}`, `GET /api/v1/licensing/alerts/expiring`
- `POST /api/v1/licensing/cases/{case_id}/learners-licence`
- `POST/GET /api/v1/licensing/cases/{case_id}/rto-tests`, `POST /api/v1/licensing/rto-tests/{attempt_id}/result`
- `POST /api/v1/licensing/cases/{case_id}/driving-licence`

## Documents (`/api/v1/documents`)
- `POST /api/v1/documents/upload`, `POST /api/v1/documents/enrollments/{enrollment_id}/e-sign`
- `GET /api/v1/documents/`, `GET /api/v1/documents/{doc_id}`, `GET /api/v1/documents/{doc_id}/download`, `PATCH /api/v1/documents/{doc_id}/verify`

## Finance, Payroll, Notifications, Analytics & Audit
- `POST/GET /api/v1/finance/invoices`, `POST /api/v1/finance/invoices/from-enrollment/{enrollment_id}`, `POST /api/v1/finance/invoices/from-extra-lesson/{purchase_id}`
- `GET /api/v1/finance/invoices/{invoice_id}`, `POST /api/v1/finance/invoices/{invoice_id}/payments`, `POST /api/v1/finance/invoices/{invoice_id}/refunds`, `GET /api/v1/finance/payments/{payment_id}/receipt`, `GET /api/v1/finance/reconciliation`
- `POST /api/v1/payroll/generate`, `GET /api/v1/payroll/`, `GET /api/v1/payroll/{payroll_id}`, `PATCH /api/v1/payroll/{payroll_id}/adjust`, `POST /api/v1/payroll/{payroll_id}/pay`
- `GET /api/v1/notifications/`, `POST /api/v1/notifications/process-due`, `POST /api/v1/notifications/scan-reminders`, `POST /api/v1/notifications/{notification_id}/retry`
- `GET /api/v1/analytics/dashboard`, `GET /api/v1/analytics/instructors`, `GET /api/v1/analytics/vehicles`, `GET /api/v1/analytics/learners-progress`
- `GET /api/v1/audit-logs/`, `GET /api/v1/audit-logs/{audit_id}`
