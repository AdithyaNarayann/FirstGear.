export type UserRole =
  | "admin"
  | "receptionist"
  | "instructor"
  | "student"
  | "parent";

export interface User {
  id: number;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user_id: number;
  email: string;
  role: UserRole;
  is_demo?: boolean;
  demo_session_id?: string | null;
}

export interface PaginatedResponse<T> {
  total: number;
  page: number;
  page_size: number;
  items: T[];
}

export type EnquirySource = "phone" | "walk_in" | "whatsapp";
export type VehicleInterest = "two_wheeler" | "car" | "undecided";
export type LeadStatus =
  | "new"
  | "contacted"
  | "trial_scheduled"
  | "trial_completed"
  | "converted"
  | "lost";
export type TrialResult =
  | "passed"
  | "needs_practice"
  | "not_interested"
  | "no_show";

export interface Lead {
  id: number;
  full_name: string;
  phone: string;
  email: string | null;
  date_of_birth: string | null;
  source: EnquirySource;
  vehicle_interest: VehicleInterest;
  interested_course_id: number | null;
  has_learner_license: boolean;
  requested_trial: boolean;
  pickup_address: string | null;
  preferred_schedule: string | null;
  preferred_instructor_gender: GenderPreference;
  notes: string | null;
  status: LeadStatus;
  assigned_staff_id: number | null;
  trial_result: TrialResult | null;
  trial_notes: string | null;
  next_follow_up_at: string | null;
  converted_at: string | null;
  created_by_id: number;
  created_at: string;
  updated_at: string;
}

export interface LeadFollowUp {
  id: number;
  lead_id: number;
  staff_user_id: number;
  channel: EnquirySource;
  notes: string;
  next_follow_up_at: string | null;
  created_at: string;
}

export interface EnquiryMetrics {
  total_enquiries: number;
  by_status: Record<string, number>;
  by_source: Record<string, number>;
  converted_count: number;
  conversion_rate_percent: number;
}

export type StudentLicenceStatus =
  | "none"
  | "ll_applied"
  | "ll_issued"
  | "dl_applied"
  | "dl_issued"
  | "expired";
export type GenderPreference = "any" | "female" | "male";
export type GuardianRelationship =
  | "father"
  | "mother"
  | "legal_guardian"
  | "other";

export interface Student {
  id: number;
  lead_id: number | null;
  user_id: number | null;
  full_name: string;
  phone: string;
  email: string | null;
  date_of_birth: string | null;
  address: string | null;
  pickup_address: string | null;
  requires_pickup: boolean;
  has_learner_license: boolean;
  licence_status: StudentLicenceStatus;
  preferred_instructor_gender: GenderPreference;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountCandidate {
  id: number;
  email: string;
  full_name: string;
  is_active: boolean;
}

export interface GuardianLink {
  guardian_id: number;
  user_id: number | null;
  full_name: string;
  phone: string;
  email: string | null;
  relationship_type: GuardianRelationship;
  is_primary: boolean;
  can_view_progress: boolean;
  can_receive_notifications: boolean;
  can_view_payments: boolean;
  can_view_bookings: boolean;
  can_view_documents: boolean;
}

export interface StudentEligibility {
  student_id: number;
  date_of_birth: string | null;
  age_years: number | null;
  eligible_two_wheeler: boolean;
  eligible_car: boolean;
  notes: string | null;
}

export type CoursePricingModel = "fixed_package" | "per_lesson";
export type CourseComponentType =
  | "driving_lesson"
  | "simulator_session"
  | "theory_access"
  | "road_signs_class"
  | "pickup_service"
  | "licence_assistance"
  | "rto_test_booking"
  | "test_day_vehicle";
export type EnrollmentStatus =
  | "pending_payment"
  | "active"
  | "completed"
  | "cancelled";

export interface CourseComponent {
  id: number;
  component_type: CourseComponentType;
  label: string;
  quantity: number;
  duration_minutes: number | null;
  vehicle_type: string | null;
}

export interface Course {
  id: number;
  code: string;
  name: string;
  description: string | null;
  price: string;
  included_govt_fee_amount: string;
  currency: string;
  pricing_model: CoursePricingModel;
  is_active: boolean;
  components: CourseComponent[];
}

export interface CourseOffer {
  id: number;
  student_id: number;
  student_name?: string | null;
  source_enrollment_id: number | null;
  source_licence_case_id: number | null;
  recommended_course_id: number;
  recommended_course_code?: string | null;
  recommended_course_name?: string | null;
  recommended_course_price?: string | null;
  status: "offered" | "accepted" | "declined" | "expired" | "converted";
  offer_message: string | null;
  staff_follow_up_notes: string | null;
  converted_enrollment_id: number | null;
  expires_at: string | null;
  responded_at: string | null;
  created_at: string;
}

export interface Enrollment {
  id: number;
  enrollment_number: string;
  student_id: number;
  student_name?: string | null;
  course_id: number;
  course_code_snapshot: string;
  course_name_snapshot: string;
  unit_price_snapshot: string;
  included_govt_fee_snapshot: string;
  quantity: number;
  total_price: string;
  status: EnrollmentStatus;
  payment_override_reason: string | null;
  cancellation_reason: string | null;
  created_at: string;
  activated_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
}

export interface CreditBalance {
  component_id: number;
  component_type: string;
  label: string;
  duration_minutes: number | null;
  vehicle_type: string | null;
  total_granted: number;
  total_used: number;
  balance: number;
  reserved_for_upcoming: number;
  available_to_book: number;
}

export interface CreditLedgerEntry {
  id: number;
  enrollment_id: number;
  enrollment_component_id: number;
  delta: number;
  reason: string;
  notes: string | null;
  idempotency_key: string | null;
  created_by_id: number | null;
  created_at: string;
}

export interface ExtraLessonPurchase {
  id: number;
  enrollment_id: number;
  enrollment_component_id: number;
  quantity: number;
  unit_price: string;
  total_price: string;
  status: "pending_payment" | "paid" | "cancelled";
  paid_at: string | null;
  created_at: string;
}

export type VehicleCategory =
  | "scooter"
  | "dual_control_car"
  | "simulator"
  | "other";
export type InstructorGender = "female" | "male" | "other";
export type EmploymentStatus = "active" | "on_leave" | "inactive";
export type CompensationModel = "hourly" | "per_lesson";

export interface Instructor {
  id: number;
  user_id: number;
  employee_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  gender: InstructorGender;
  employment_status: EmploymentStatus;
  licence_number: string | null;
  licence_expiry: string | null;
  experience_years: number;
  joining_date: string;
  compensation_model: CompensationModel | null;
  compensation_rate: string | null;
  is_active: boolean;
  vehicle_categories: VehicleCategory[];
  created_at: string;
}

export type VehicleAvailabilityStatus =
  | "available"
  | "in_maintenance"
  | "breakdown"
  | "unavailable";

export interface Vehicle {
  id: number;
  registration_number: string;
  vehicle_type: VehicleCategory;
  brand: string;
  model: string;
  transmission_type: "manual" | "automatic" | "cvt" | "na";
  fuel_type: "petrol" | "diesel" | "cng" | "electric" | "na";
  is_dual_control: boolean;
  is_active: boolean;
  availability_status: VehicleAvailabilityStatus;
  insurance_expiry: string | null;
  registration_expiry: string | null;
  puc_expiry: string | null;
  fitness_expiry: string | null;
  service_due_date: string | null;
  service_due_odometer_km: number | null;
  odometer_km: number;
  notes: string | null;
  created_at: string;
}

export interface MaintenanceRecord {
  id: number;
  vehicle_id: number;
  maintenance_type: string;
  status: string;
  is_breakdown: boolean;
  reported_at: string;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  odometer_km: number | null;
  estimated_cost: string;
  cost: string;
  vendor_name: string | null;
  description: string;
  completion_notes: string | null;
  receipt_document_id: number | null;
  availability_block_id: number | null;
  affected_booking_ids: number[];
  created_at: string;
}

export interface BreakdownReportResponse {
  vehicle_id: number;
  maintenance_record: MaintenanceRecord;
  affected_bookings_count: number;
  reassigned_booking_ids: number[];
  unassigned_booking_ids: number[];
}

export interface TrafficFine {
  id: number;
  vehicle_id: number;
  violation_at: string;
  challan_number: string | null;
  violation_type: string;
  location: string | null;
  amount: string;
  status: "unpaid" | "disputed" | "paid" | "waived";
  attributed_lesson_id: number | null;
  attributed_instructor_id: number | null;
  attributed_student_id: number | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface VehicleExpense {
  id: number;
  vehicle_id: number;
  category: string;
  amount: string;
  incurred_on: string;
  description: string;
  vendor_name: string | null;
  reference_number: string | null;
  created_at: string;
}

export interface Shift {
  id: number;
  instructor_id: number;
  shift_type: "morning" | "evening" | "custom";
  day_of_week: number | null;
  shift_date: string | null;
  start_time: string;
  end_time: string;
  is_active: boolean;
  created_at: string;
}

export interface InstructorLeave {
  id: number;
  instructor_id: number;
  leave_type: "casual" | "sick" | "earned" | "emergency" | "other";
  start_at: string;
  end_at: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reason: string;
  approved_by_id: number | null;
  created_at: string;
}

export interface Classroom {
  id: number;
  code: string;
  name: string;
  capacity: number;
  location: string | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
}

export interface SchoolHoliday {
  id: number;
  holiday_date: string;
  name: string;
  is_closed: boolean;
  created_at: string;
}

export interface AvailableSlot {
  start_time: string;
  end_time: string;
  available_instructor_ids: number[];
  available_vehicle_ids: number[];
  available_classroom_ids: number[];
}

export type LessonBookingStatus =
  | "scheduled"
  | "rescheduled"
  | "in_progress"
  | "completed"
  | "cancelled_early"
  | "cancelled_late"
  | "no_show";

export interface LessonBooking {
  id: number;
  booking_number: string;
  is_trial: boolean;
  lead_id: number | null;
  lead_name?: string | null;
  student_id: number | null;
  student_name?: string | null;
  enrollment_id: number | null;
  enrollment_component_id: number | null;
  session_type: string;
  instructor_id: number | null;
  instructor_name?: string | null;
  vehicle_id: number | null;
  vehicle_label?: string | null;
  classroom_id?: number | null;
  classroom_label?: string | null;
  pickup_buffer_minutes?: number;
  effective_start_time?: string | null;
  start_time: string;
  end_time: string;
  status: LessonBookingStatus;
  pickup_required: boolean;
  pickup_address: string | null;
  preferred_instructor_gender: string | null;
  credit_consumed: boolean;
  needs_reassignment: boolean;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
}

export interface BookingContext {
  booking: LessonBooking;
  student_id: number | null;
  student_name: string | null;
  student_phone: string | null;
  pickup_required: boolean;
  pickup_address: string | null;
  remaining_component_credits: number | null;
  component_name: string | null;
  recent_evaluations: {
    booking_id: number;
    booking_number: string | null;
    recorded_at: string;
    overall_rating: number;
    summary_notes: string;
    weak_areas: string | null;
    improvement_areas: string | null;
    recommended_next_practice: string | null;
  }[];
  skill_summaries: {
    skill_id: number;
    skill_name: string;
    category: string | null;
    latest_rating: number;
    sessions_practised: number;
    weak_area_flagged: boolean;
  }[];
}

export interface DrivingSkill {
  id: number;
  code: string;
  name: string;
  category: string;
  description: string | null;
  is_active: boolean;
}

export interface StudentProgressReport {
  student_id: number;
  total_evaluations: number;
  average_overall_rating: number | null;
  flagged_weak_skills: string[];
  skill_summary: {
    skill_id: number;
    skill_code: string;
    skill_name: string;
    attempts: number;
    first_rating?: number;
    latest_rating: number;
    average_rating: number;
    improvement_delta?: number;
    weak_area_flagged: boolean;
  }[];
  evaluations: {
    id: number;
    booking_id: number;
    booking_number?: string | null;
    student_id: number;
    instructor_id: number;
    instructor_name?: string | null;
    overall_rating: number;
    summary_notes: string;
    weak_areas: string | null;
    improvement_areas: string | null;
    recommended_next_practice: string | null;
    recorded_at: string;
    skills: {
      id: number;
      skill_id: number;
      skill_code: string;
      skill_name: string;
      rating: number;
      notes: string | null;
      weak_area_flagged: boolean;
      recorded_at: string;
    }[];
  }[];
}

export interface CourseReview {
  id: number;
  student_id: number;
  enrollment_id: number | null;
  rating: number | null;
  comment: string | null;
  status: "requested" | "submitted" | "declined";
  requested_at: string;
  submitted_at: string | null;
}

export interface QuestionCategory {
  id: number;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

export interface AttemptStart {
  attempt_id: number;
  student_id: number;
  category_id: number | null;
  total_questions: number;
  pass_percentage: string;
  status: "in_progress" | "submitted";
  started_at: string;
  questions: {
    id: number;
    category_id: number;
    prompt: string;
    options: { key: string; text: string }[];
    difficulty: "easy" | "medium" | "hard";
  }[];
}

export interface AttemptResult {
  attempt_id: number;
  student_id: number;
  category_id: number | null;
  total_questions: number;
  pass_percentage: string;
  score_count: number | null;
  score_percentage: string | null;
  passed: boolean | null;
  status: "in_progress" | "submitted";
  started_at: string;
  submitted_at: string | null;
  breakdown: {
    question_id: number;
    prompt: string;
    selected_option: string | null;
    correct_option: string;
    is_correct: boolean;
    explanation: string | null;
  }[];
}

export interface ReadinessAssessment {
  student_id: number;
  student_name?: string;
  student_phone?: string;
  licence_status?: string;
  theory_attempts_count: number;
  theory_passed_count: number;
  latest_theory_score_percent: string | null;
  best_theory_score_percent: string | null;
  practical_evaluations_count: number;
  practical_average_rating: number | null;
  is_ready_for_learners_test: boolean;
  is_ready_for_driving_test: boolean;
  readiness_notes: string[];
}

export interface StudentKycSlot {
  document_type: string;
  label: string;
  status: "valid" | "expired" | "pending" | "rejected" | "missing";
  needs_collection: boolean;
  document_id: number | null;
  original_filename: string | null;
  expiry_date: string | null;
  rejection_reason: string | null;
}

export interface StudentKycStatus {
  student_id: number;
  student_name: string;
  ready_for_enrolment_kyc: boolean;
  slots: StudentKycSlot[];
}

export interface SchoolSettings {
  id: number;
  school_name: string;
  extra_lesson_price: string;
  default_tax_rate_percent: string;
  min_activation_payment_percent: string;
  operating_start_hour: number;
  operating_end_hour: number;
  cancellation_cutoff_hours: number;
  reminder_lead_hours: number;
  pickup_buffer_minutes: number;
  updated_by_id: number | null;
  updated_at: string;
}

export interface LicenceCase {
  id: number;
  student_id: number;
  enrollment_id: number | null;
  rto_office: string;
  vehicle_class: string;
  stage: string;
  documents_submitted: boolean;
  ll_application_number: string | null;
  ll_application_date: string | null;
  ll_number: string | null;
  ll_issue_date: string | null;
  ll_expiry_date: string | null;
  dl_eligibility_date: string | null;
  dl_application_number: string | null;
  dl_number: string | null;
  dl_issue_date: string | null;
  dl_expiry_date: string | null;
  notes: string | null;
  created_at: string;
}

export interface RTOTestAttempt {
  id: number;
  licence_case_id: number;
  student_id: number;
  attempt_number: number;
  test_date: string;
  rto_office: string;
  practised_vehicle_id: number | null;
  assigned_vehicle_id: number | null;
  booking_id: number | null;
  outcome: "scheduled" | "passed" | "failed" | "absent" | "cancelled";
  failure_reason: string | null;
  retest_eligible_from: string | null;
  recorded_at: string | null;
  created_at: string;
}

export interface DocumentRecord {
  id: number;
  owner_type: "student" | "vehicle" | "instructor" | "enrollment";
  owner_id: number;
  student_id: number | null;
  document_type: string;
  original_filename: string;
  content_type: string;
  file_size_bytes: number;
  checksum_sha256: string;
  upload_status: string;
  verification_status: "pending" | "verified" | "rejected";
  verified_by_id: number | null;
  verified_at: string | null;
  rejection_reason: string | null;
  expiry_date: string | null;
  notes: string | null;
  signer_name?: string | null;
  terms_version?: string | null;
  signed_at?: string | null;
  signature_channel?: string | null;
  uploaded_by_id: number;
  created_at: string;
}

export interface EnrollmentTerms {
  enrollment_id: number;
  enrollment_number: string;
  student_id: number;
  student_name: string;
  course_name: string;
  total_price: string;
  included_govt_fee: string;
  terms_version: string;
  terms_text: string;
  already_signed: boolean;
  signed_document_id: number | null;
  signed_at: string | null;
  signer_name: string | null;
}

export interface QuestionBankAvailability {
  total_active_questions: number;
  by_category: {
    category_id: number;
    code: string;
    name: string;
    active_count: number;
  }[];
}

export interface InvoiceLineItem {
  id: number;
  category: string;
  description: string;
  quantity: number;
  unit_price: string;
  is_govt_fee: boolean;
  is_taxable: boolean;
  tax_rate_percent: string;
  line_subtotal: string;
  line_tax: string;
  line_total: string;
}

export interface PaymentRecord {
  id: number;
  receipt_number: string;
  invoice_id: number;
  student_id: number;
  amount: string;
  payment_method: string;
  status: string;
  reference_number: string | null;
  idempotency_key: string | null;
  paid_at: string;
  notes: string | null;
}

export interface RefundRecord {
  id: number;
  refund_number: string;
  invoice_id: number;
  payment_id: number | null;
  amount: string;
  refund_method: string;
  reason: string;
  refunded_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  student_id: number;
  student_name?: string | null;
  enrollment_id: number | null;
  extra_lesson_purchase_id: number | null;
  currency: string;
  subtotal_amount: string;
  tax_amount: string;
  govt_fee_amount: string;
  total_amount: string;
  paid_amount: string;
  refunded_amount: string;
  outstanding_balance: string;
  status: "draft" | "issued" | "partially_paid" | "paid" | "refunded" | "void";
  due_date: string | null;
  issued_at: string;
  notes: string | null;
  line_items: InvoiceLineItem[];
  payments: PaymentRecord[];
  refunds: RefundRecord[];
}

export interface PayrollRecord {
  id: number;
  payroll_number: string;
  instructor_id: number;
  period_start: string;
  period_end: string;
  completed_lessons_count: number;
  total_teaching_minutes: number;
  total_teaching_hours: string;
  compensation_model_snapshot: string;
  rate_snapshot: string;
  gross_amount: string;
  adjustments_amount: string;
  adjustment_notes: string | null;
  net_amount: string;
  status: "draft" | "approved" | "paid" | "cancelled";
  paid_at: string | null;
  payment_reference: string | null;
  created_at: string;
  items: {
    id: number;
    booking_id: number;
    duration_minutes: number;
    amount: string;
  }[];
}

export interface NotificationItem {
  id: number;
  event_type: string;
  channel: "email" | "sms" | "whatsapp" | "in_app";
  recipient_user_id: number | null;
  recipient_address: string;
  subject: string | null;
  body: string;
  payload_json: Record<string, unknown> | null;
  status: "pending" | "processing" | "sent" | "retry_scheduled" | "failed" | "cancelled";
  scheduled_for: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  provider_name: string | null;
  sent_at: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface OwnerDashboardData {
  period: string;
  start_date: string;
  end_date: string;
  enquiries: {
    total_enquiries: number;
    new_enquiries_in_period: number;
    converted_in_period: number;
    total_converted_all_time: number;
    conversion_rate_percent: number;
  };
  learners_and_enrolments: {
    active_students: number;
    active_enrolments: number;
    completed_courses_in_period: number;
  };
  lessons: {
    upcoming_lessons: number;
    completed_lessons_in_period: number;
    cancelled_lessons_in_period: number;
    no_show_lessons_in_period: number;
    total_teaching_hours_in_period: string;
  };
  utilisation: {
    active_instructors: number;
    instructor_utilisation_percent: number;
    active_vehicles: number;
    vehicle_utilisation_percent: number;
    vehicle_breakdowns_in_period: number;
  };
  financials: {
    billed_school_service_fees: string;
    billed_gst_tax: string;
    billed_govt_rto_fees: string;
    total_billed: string;
    payments_collected_in_period: string;
    refunds_in_period: string;
    net_cash_collected_in_period: string;
    outstanding_receivables_total: string;
    extra_lesson_revenue_billed: string;
    licence_service_revenue_billed: string;
    refresher_lesson_revenue_billed: string;
    revenue_per_course: {
      course_code: string;
      course_name: string;
      billed_school_fee: string;
      billed_total: string;
      net_collected: string;
    }[];
    revenue_by_payment_method: Record<string, string>;
  };
  costs_and_margin: {
    vehicle_operating_costs: string;
    instructor_payroll_costs: string;
    total_tracked_operating_costs: string;
    billed_school_fees_excl_gst_and_govt: string;
    estimated_operating_margin_on_tracked_costs: string;
    accounting_note: string;
  };
  licensing: {
    total_completed_rto_tests: number;
    first_attempt_total: number;
    first_attempt_passed: number;
    first_attempt_pass_rate_percent: number;
  };
}

export interface AuditLogItem {
  id: number;
  actor_user_id: number | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  request_id: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface GlobalSearchResult {
  type: "enquiry" | "student" | "vehicle" | "instructor";
  id: number;
  title: string;
  subtitle: string;
  path: string;
}
