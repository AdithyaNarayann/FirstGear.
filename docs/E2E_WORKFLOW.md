# End-to-End Learner Lifecycle Workflow

This document outlines the verified 29-step lifecycle implemented and covered by `tests/test_e2e_lifecycle.py`:

1. **Enquiry Intake**: Receptionist creates a lead via `POST /api/v1/enquiries/`.
2. **Trial Lesson Booking**: Receptionist schedules a trial lesson via `POST /api/v1/enquiries/{lead_id}/trial-lesson` respecting operating hours (`06:00–20:00 IST`), instructor shift/qualification/gender preference, and vehicle availability.
3. **Trial Completion**: Receptionist records outcome via `POST /api/v1/enquiries/{lead_id}/trial-result`.
4. **Lead Conversion**: `POST /api/v1/enquiries/{lead_id}/convert` atomically creates the `Student` profile, marks the lead `converted`, and backfills `student_id` onto the trial booking.
5. **Document Verification**: Staff or learner uploads ID/address/photo via `POST /api/v1/documents/upload`; staff verifies via `PATCH /api/v1/documents/{doc_id}/verify`.
6. **Course Enrolment & E-Sign**: Staff creates an enrolment (`POST /api/v1/enrollments/`) snapshotting course price & components; learner signs via `POST /api/v1/documents/enrollments/{id}/e-sign`.
7. **GST Invoice Generation**: `POST /api/v1/finance/invoices/from-enrollment/{id}` creates an immutable invoice separating school service fees, configured GST, and any non-taxable government RTO fees.
8–12. **Partial Payment & Auto-Activation**: Recording a qualifying payment (`>= MIN_ACTIVATION_PAYMENT_PERCENT`, default `50%`) via `POST /api/v1/finance/invoices/{id}/payments` updates the invoice to `partially_paid`, activates the enrolment atomically, and grants initial credits (20 driving lessons + 4 simulator sessions for *Car Learner*) into `credit_ledger`.
13–15. **Slot Discovery & Concurrency-Safe Booking**: Student queries `GET /api/v1/scheduling/available-slots` and books a 45-minute lesson via `POST /api/v1/scheduling/bookings`, guarded by PostgreSQL GiST exclusion constraints.
16–18. **Lesson Completion & Credit Consumption**: Assigned instructor submits evaluation & skill ratings via `POST /api/v1/lessons/bookings/{id}/complete`, atomically consuming 1 credit idempotently and appending `skill_progress_records`.
19. **Parent Progress View**: Linked guardian with `can_view_progress=true` views progress via `GET /api/v1/lessons/students/{id}/progress`.
20–21. **Theory Practice Test & Readiness**: Student starts randomized test via `POST /api/v1/assessments/attempts` (answers omitted until submission), submits via `POST /api/v1/assessments/attempts/{id}/submit`, and checks `GET /api/v1/assessments/students/{id}/readiness`.
22–27. **Licensing, 30-Day Eligibility, Retest & Final DL**: Staff opens a case (`POST /api/v1/licensing/cases`), records Learner's Licence (`POST /api/v1/licensing/cases/{id}/learners-licence`), waits for `dl_eligibility_date` (+30 days) within `ll_expiry_date` (+6 months), schedules RTO test (`POST /api/v1/licensing/cases/{id}/rto-tests`) reserving the learner's practised vehicle, handles failure + extra lesson purchase + retest if needed, passes, and records the final Driving Licence (`POST /api/v1/licensing/cases/{id}/driving-licence`).
28. **Post-Pass Review**: Passing triggers a `CourseReview` request that the learner submits via `POST /api/v1/lessons/reviews/{id}/submit`.
29. **Owner Analytics Dashboard**: `GET /api/v1/analytics/dashboard` aggregates conversions, revenue by course & payment method, outstanding receivables, tracked vehicle & payroll costs, and RTO first-attempt pass rates in SQL.
