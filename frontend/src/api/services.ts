import { apiDownloadBlob, apiRequest } from "./client";
import type {
  AccountCandidate,
  AttemptResult,
  AttemptStart,
  AuditLogItem,
  AvailableSlot,
  BookingContext,
  BreakdownReportResponse,
  Classroom,
  Course,
  CourseOffer,
  CourseReview,
  CreditBalance,
  CreditLedgerEntry,
  DocumentRecord,
  DrivingSkill,
  EnquiryMetrics,
  Enrollment,
  EnrollmentTerms,
  ExtraLessonPurchase,
  GlobalSearchResult,
  GuardianLink,
  Instructor,
  InstructorLeave,
  Invoice,
  Lead,
  LeadFollowUp,
  LessonBooking,
  LicenceCase,
  MaintenanceRecord,
  NotificationItem,
  OwnerDashboardData,
  PaginatedResponse,
  PaymentRecord,
  PayrollRecord,
  QuestionBankAvailability,
  QuestionCategory,
  ReadinessAssessment,
  RefundRecord,
  RTOTestAttempt,
  SchoolHoliday,
  SchoolSettings,
  Shift,
  Student,
  StudentEligibility,
  StudentKycStatus,
  StudentProgressReport,
  TokenResponse,
  TrafficFine,
  User,
  UserRole,
  Vehicle,
  VehicleExpense,
} from "../types/api";

export const authApi = {
  login: (email: string, password: string) =>
    apiRequest<TokenResponse>("/api/v1/auth/login", {
      method: "POST",
      body: { email, password },
      skipAuthRedirect: true,
    }),
  register: (data: {
    email: string;
    password: string;
    full_name?: string;
    phone?: string;
    role: "student" | "parent";
  }) =>
    apiRequest<User>("/api/v1/auth/register", {
      method: "POST",
      body: data,
      skipAuthRedirect: true,
    }),
  me: () => apiRequest<User>("/api/v1/auth/me"),
  refreshDemoSession: () =>
    apiRequest<TokenResponse>("/api/v1/auth/demo-refresh", {
      method: "POST",
      skipAuthRedirect: true,
    }),
  logout: () =>
    apiRequest<{ message: string }>("/api/v1/auth/logout", {
      method: "POST",
      skipAuthRedirect: true,
    }),
  changePassword: (current_password: string, new_password: string) =>
    apiRequest<{ message: string }>("/api/v1/auth/change-password", {
      method: "POST",
      body: { current_password, new_password },
    }),
};

export const usersApi = {
  list: (params?: {
    q?: string;
    role?: UserRole;
    is_active?: boolean;
    page?: number;
    page_size?: number;
  }) => apiRequest<PaginatedResponse<User>>("/api/v1/users/", { params }),
  create: (data: {
    email: string;
    password: string;
    role: UserRole;
    full_name?: string;
    phone?: string;
    is_active?: boolean;
  }) => apiRequest<User>("/api/v1/users/", { method: "POST", body: data }),
  updateRole: (userId: number, role: UserRole) =>
    apiRequest<User>(`/api/v1/users/${userId}/role`, {
      method: "PATCH",
      body: { role },
    }),
  updateStatus: (userId: number, is_active: boolean) =>
    apiRequest<User>(`/api/v1/users/${userId}/status`, {
      method: "PATCH",
      body: { is_active },
    }),
};

export const searchApi = {
  search: (q: string) =>
    apiRequest<{ results: GlobalSearchResult[] }>("/api/v1/search/", {
      params: { q },
    }),
};

export const enquiriesApi = {
  list: (params?: {
    q?: string;
    lead_status?: string;
    vehicle_interest?: string;
    source?: string;
    page?: number;
    page_size?: number;
  }) => apiRequest<PaginatedResponse<Lead>>("/api/v1/enquiries/", { params }),
  get: (leadId: number) => apiRequest<Lead>(`/api/v1/enquiries/${leadId}`),
  metrics: () => apiRequest<EnquiryMetrics>("/api/v1/enquiries/metrics"),
  create: (data: Record<string, unknown>) =>
    apiRequest<Lead>("/api/v1/enquiries/", { method: "POST", body: data }),
  update: (leadId: number, data: Record<string, unknown>) =>
    apiRequest<Lead>(`/api/v1/enquiries/${leadId}`, {
      method: "PATCH",
      body: data,
    }),
  updateStatus: (leadId: number, status: string) =>
    apiRequest<Lead>(`/api/v1/enquiries/${leadId}/status`, {
      method: "PATCH",
      body: { status },
    }),
  listFollowUps: (leadId: number) =>
    apiRequest<LeadFollowUp[]>(`/api/v1/enquiries/${leadId}/follow-ups`),
  listTrialBookings: (leadId: number) =>
    apiRequest<LessonBooking[]>(`/api/v1/enquiries/${leadId}/trial-bookings`),
  addFollowUp: (
    leadId: number,
    data: { channel: string; notes: string; next_follow_up_at?: string | null }
  ) =>
    apiRequest<LeadFollowUp>(`/api/v1/enquiries/${leadId}/follow-ups`, {
      method: "POST",
      body: data,
    }),
  scheduleTrial: (leadId: number, data: Record<string, unknown>) =>
    apiRequest<LessonBooking>(`/api/v1/enquiries/${leadId}/trial-lesson`, {
      method: "POST",
      body: data,
    }),
  recordTrialResult: (
    leadId: number,
    data: { result: string; notes?: string; booking_id?: number }
  ) =>
    apiRequest<Lead>(`/api/v1/enquiries/${leadId}/trial-result`, {
      method: "POST",
      body: data,
    }),
  convert: (leadId: number, data: Record<string, unknown>) =>
    apiRequest<Student>(`/api/v1/enquiries/${leadId}/convert`, {
      method: "POST",
      body: data,
    }),
};

export const studentsApi = {
  list: (params?: { q?: string; page?: number; page_size?: number }) =>
    apiRequest<PaginatedResponse<Student>>("/api/v1/students/", { params }),
  get: (studentId: number) =>
    apiRequest<Student>(`/api/v1/students/${studentId}`),
  create: (data: Record<string, unknown>) =>
    apiRequest<Student>("/api/v1/students/", { method: "POST", body: data }),
  update: (studentId: number, data: Record<string, unknown>) =>
    apiRequest<Student>(`/api/v1/students/${studentId}`, {
      method: "PATCH",
      body: data,
    }),
  updateSelf: (data: Record<string, unknown>) =>
    apiRequest<Student>("/api/v1/students/me", {
      method: "PATCH",
      body: data,
    }),
  accountCandidates: (q?: string) =>
    apiRequest<AccountCandidate[]>("/api/v1/students/account-candidates", {
      params: { q, unlinked_only: true },
    }),
  eligibility: (studentId: number) =>
    apiRequest<StudentEligibility>(`/api/v1/students/${studentId}/eligibility`),
  history: (studentId: number) =>
    apiRequest<Record<string, unknown>>(`/api/v1/students/${studentId}/history`),
  linkAccount: (studentId: number, user_id: number) =>
    apiRequest<Student>(`/api/v1/students/${studentId}/account`, {
      method: "POST",
      body: { user_id },
    }),
  unlinkAccount: (studentId: number) =>
    apiRequest<Student>(`/api/v1/students/${studentId}/account`, {
      method: "DELETE",
    }),
  listGuardians: (studentId: number) =>
    apiRequest<GuardianLink[]>(`/api/v1/students/${studentId}/guardians`),
  addGuardian: (studentId: number, data: Record<string, unknown>) =>
    apiRequest<GuardianLink>(`/api/v1/students/${studentId}/guardians`, {
      method: "POST",
      body: data,
    }),
  updateGuardian: (
    studentId: number,
    guardianId: number,
    data: Record<string, unknown>
  ) =>
    apiRequest<GuardianLink>(
      `/api/v1/students/${studentId}/guardians/${guardianId}`,
      { method: "PATCH", body: data }
    ),
  removeGuardian: (studentId: number, guardianId: number) =>
    apiRequest<{ message: string }>(
      `/api/v1/students/${studentId}/guardians/${guardianId}`,
      { method: "DELETE" }
    ),
};

export const coursesApi = {
  list: (active_only = true) =>
    apiRequest<Course[]>("/api/v1/courses/", { params: { active_only } }),
  create: (data: Record<string, unknown>) =>
    apiRequest<Course>("/api/v1/courses/", { method: "POST", body: data }),
  update: (courseId: number, data: Record<string, unknown>) =>
    apiRequest<Course>(`/api/v1/courses/${courseId}`, {
      method: "PATCH",
      body: data,
    }),
  addComponent: (courseId: number, data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(`/api/v1/courses/${courseId}/components`, {
      method: "POST",
      body: data,
    }),
  updateComponent: (
    courseId: number,
    componentId: number,
    data: Record<string, unknown>
  ) =>
    apiRequest<Record<string, unknown>>(
      `/api/v1/courses/${courseId}/components/${componentId}`,
      { method: "PATCH", body: data }
    ),
  deleteComponent: (courseId: number, componentId: number) =>
    apiRequest<void>(`/api/v1/courses/${courseId}/components/${componentId}`, {
      method: "DELETE",
    }),
  listOffers: (params?: { student_id?: number; offer_status?: string }) =>
    apiRequest<CourseOffer[]>("/api/v1/courses/offers", { params }),
  createOffer: (data: Record<string, unknown>) =>
    apiRequest<CourseOffer>("/api/v1/courses/offers", {
      method: "POST",
      body: data,
    }),
  respondOffer: (
    offerId: number,
    data: { accept: boolean; create_enrollment_consent?: boolean; notes?: string }
  ) =>
    apiRequest<CourseOffer>(`/api/v1/courses/offers/${offerId}/respond`, {
      method: "POST",
      body: data,
    }),
  followUpOffer: (
    offerId: number,
    data: { staff_follow_up_notes: string; status?: string }
  ) =>
    apiRequest<CourseOffer>(`/api/v1/courses/offers/${offerId}/follow-up`, {
      method: "PATCH",
      body: data,
    }),
};

export const enrollmentsApi = {
  list: (params?: { student_id?: number; page?: number; page_size?: number }) =>
    apiRequest<PaginatedResponse<Enrollment>>("/api/v1/enrollments/", {
      params,
    }),
  get: (enrollmentId: number) =>
    apiRequest<Enrollment>(`/api/v1/enrollments/${enrollmentId}`),
  create: (data: { student_id: number; course_id: number; quantity?: number }) =>
    apiRequest<Enrollment>("/api/v1/enrollments/", {
      method: "POST",
      body: data,
    }),
  activate: (
    enrollmentId: number,
    data?: { override_payment_check?: boolean; override_reason?: string }
  ) =>
    apiRequest<Enrollment>(`/api/v1/enrollments/${enrollmentId}/activate`, {
      method: "POST",
      body: data || {},
    }),
  complete: (enrollmentId: number) =>
    apiRequest<Enrollment>(`/api/v1/enrollments/${enrollmentId}/complete`, {
      method: "POST",
    }),
  cancel: (enrollmentId: number, reason: string) =>
    apiRequest<Enrollment>(`/api/v1/enrollments/${enrollmentId}/cancel`, {
      method: "POST",
      body: { reason },
    }),
  credits: (enrollmentId: number) =>
    apiRequest<CreditBalance[]>(`/api/v1/enrollments/${enrollmentId}/credits`),
  creditLedger: (enrollmentId: number) =>
    apiRequest<CreditLedgerEntry[]>(
      `/api/v1/enrollments/${enrollmentId}/credits/ledger`
    ),
  adjustCredits: (enrollmentId: number, data: Record<string, unknown>) =>
    apiRequest<CreditLedgerEntry>(
      `/api/v1/enrollments/${enrollmentId}/credits/adjust`,
      { method: "POST", body: data }
    ),
  listExtraLessons: (enrollmentId: number) =>
    apiRequest<ExtraLessonPurchase[]>(
      `/api/v1/enrollments/${enrollmentId}/extra-lessons`
    ),
  purchaseExtraLessons: (enrollmentId: number, quantity: number) =>
    apiRequest<ExtraLessonPurchase>(
      `/api/v1/enrollments/${enrollmentId}/extra-lessons`,
      { method: "POST", body: { quantity } }
    ),
};

export const instructorsApi = {
  list: (params?: {
    q?: string;
    gender?: string;
    vehicle_category?: string;
    active_only?: boolean;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<Instructor>>("/api/v1/instructors/", {
      params,
    }),
  me: () =>
    apiRequest<{
      profile: Instructor;
      teaching_summary: {
        instructor_id: number;
        completed_lessons: number;
        total_minutes: number;
        total_hours: string;
      };
      shifts: Shift[];
      upcoming_lessons: LessonBooking[];
      recent_payrolls: PayrollRecord[];
    }>("/api/v1/instructors/me"),
  create: (data: Record<string, unknown>) =>
    apiRequest<Instructor>("/api/v1/instructors/", {
      method: "POST",
      body: data,
    }),
  update: (instructorId: number, data: Record<string, unknown>) =>
    apiRequest<Instructor>(`/api/v1/instructors/${instructorId}`, {
      method: "PATCH",
      body: data,
    }),
  updateCategories: (instructorId: number, vehicle_categories: string[]) =>
    apiRequest<Instructor>(`/api/v1/instructors/${instructorId}/categories`, {
      method: "PUT",
      body: { vehicle_categories },
    }),
  teachingHours: (instructorId: number) =>
    apiRequest<{
      instructor_id: number;
      completed_lessons: number;
      total_minutes: number;
      total_hours: string;
    }>(`/api/v1/instructors/${instructorId}/teaching-hours`),
};

export const fleetApi = {
  listVehicles: (params?: {
    q?: string;
    vehicle_type?: string;
    availability_status?: string;
    active_only?: boolean;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<Vehicle>>("/api/v1/fleet/vehicles", {
      params,
    }),
  createVehicle: (data: Record<string, unknown>) =>
    apiRequest<Vehicle>("/api/v1/fleet/vehicles", {
      method: "POST",
      body: data,
    }),
  updateVehicle: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<Vehicle>(`/api/v1/fleet/vehicles/${vehicleId}`, {
      method: "PATCH",
      body: data,
    }),
  expiryAlerts: (days_ahead = 30) =>
    apiRequest<
      {
        vehicle_id: number;
        registration_number: string;
        vehicle_type: string;
        alerts: {
          type: string;
          label: string;
          due_date?: string;
          expired: boolean;
        }[];
      }[]
    >("/api/v1/fleet/alerts/expiries", { params: { days_ahead } }),
  operatingCosts: (params?: {
    vehicle_id?: number;
    start_date?: string;
    end_date?: string;
  }) =>
    apiRequest<{
      vehicle_id: number | null;
      total_cost: string;
      by_category: Record<string, string>;
    }>("/api/v1/fleet/operating-costs", { params }),
  listMaintenance: (vehicleId: number) =>
    apiRequest<MaintenanceRecord[]>(
      `/api/v1/fleet/vehicles/${vehicleId}/maintenance`
    ),
  listAllMaintenance: (params?: {
    vehicle_id?: number;
    maintenance_status?: string;
  }) => apiRequest<MaintenanceRecord[]>("/api/v1/fleet/maintenance", { params }),
  addAvailabilityBlock: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(
      `/api/v1/fleet/vehicles/${vehicleId}/availability-blocks`,
      { method: "POST", body: data }
    ),
  scheduleMaintenance: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<MaintenanceRecord>(
      `/api/v1/fleet/vehicles/${vehicleId}/maintenance`,
      { method: "POST", body: data }
    ),
  completeMaintenance: (maintenanceId: number, data: Record<string, unknown>) =>
    apiRequest<MaintenanceRecord>(
      `/api/v1/fleet/maintenance/${maintenanceId}/complete`,
      { method: "POST", body: data }
    ),
  reportBreakdown: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<BreakdownReportResponse>(
      `/api/v1/fleet/vehicles/${vehicleId}/breakdown`,
      { method: "POST", body: data }
    ),
  logFuel: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(
      `/api/v1/fleet/vehicles/${vehicleId}/fuel`,
      { method: "POST", body: data }
    ),
  listFines: (vehicle_id?: number) =>
    apiRequest<TrafficFine[]>("/api/v1/fleet/fines", {
      params: { vehicle_id },
    }),
  recordFine: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<TrafficFine>(`/api/v1/fleet/vehicles/${vehicleId}/fines`, {
      method: "POST",
      body: data,
    }),
  payFine: (fineId: number) =>
    apiRequest<TrafficFine>(`/api/v1/fleet/fines/${fineId}/pay`, {
      method: "POST",
    }),
  listExpenses: (params?: { vehicle_id?: number; category?: string }) =>
    apiRequest<VehicleExpense[]>("/api/v1/fleet/expenses", { params }),
  recordExpense: (vehicleId: number, data: Record<string, unknown>) =>
    apiRequest<VehicleExpense>(`/api/v1/fleet/vehicles/${vehicleId}/expenses`, {
      method: "POST",
      body: data,
    }),
};

export const schedulingApi = {
  availableSlots: (params: {
    target_date: string;
    duration_minutes: number;
    vehicle_category: string;
    session_type?: string;
    classroom_id?: number;
    gender_preference?: string;
    instructor_id?: number;
    vehicle_id?: number;
    pickup_required?: boolean;
    slot_step_minutes?: number;
  }) =>
    apiRequest<AvailableSlot[]>("/api/v1/scheduling/available-slots", {
      params,
    }),
  listClassrooms: (include_inactive = false) =>
    apiRequest<Classroom[]>("/api/v1/scheduling/classrooms", {
      params: { include_inactive },
    }),
  createClassroom: (data: Record<string, unknown>) =>
    apiRequest<Classroom>("/api/v1/scheduling/classrooms", {
      method: "POST",
      body: data,
    }),
  updateClassroom: (classroomId: number, data: Record<string, unknown>) =>
    apiRequest<Classroom>(`/api/v1/scheduling/classrooms/${classroomId}`, {
      method: "PATCH",
      body: data,
    }),
  listBookings: (params?: {
    student_id?: number;
    instructor_id?: number;
    vehicle_id?: number;
    booking_status?: string;
    needs_reassignment?: boolean;
    date?: string;
    start_date?: string;
    end_date?: string;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<LessonBooking>>(
      "/api/v1/scheduling/bookings",
      { params }
    ),
  bookingContext: (bookingId: number) =>
    apiRequest<BookingContext>(
      `/api/v1/scheduling/bookings/${bookingId}/context`
    ),
  book: (data: Record<string, unknown>) =>
    apiRequest<LessonBooking>("/api/v1/scheduling/bookings", {
      method: "POST",
      body: data,
    }),
  reschedule: (bookingId: number, data: Record<string, unknown>) =>
    apiRequest<LessonBooking>(
      `/api/v1/scheduling/bookings/${bookingId}/reschedule`,
      { method: "PATCH", body: data }
    ),
  reassign: (bookingId: number, data: Record<string, unknown>) =>
    apiRequest<LessonBooking>(
      `/api/v1/scheduling/bookings/${bookingId}/reassign`,
      { method: "POST", body: data }
    ),
  updatePickup: (
    bookingId: number,
    data: { pickup_required: boolean; pickup_address?: string | null }
  ) =>
    apiRequest<LessonBooking>(
      `/api/v1/scheduling/bookings/${bookingId}/pickup`,
      { method: "PATCH", body: data }
    ),
  cancel: (bookingId: number, reason: string) =>
    apiRequest<LessonBooking>(
      `/api/v1/scheduling/bookings/${bookingId}/cancel`,
      { method: "POST", body: { reason } }
    ),
  bookingEvents: (bookingId: number) =>
    apiRequest<Record<string, unknown>[]>(
      `/api/v1/scheduling/bookings/${bookingId}/events`
    ),
  listShifts: (instructor_id?: number) =>
    apiRequest<Shift[]>("/api/v1/scheduling/shifts", {
      params: { instructor_id },
    }),
  createShift: (data: Record<string, unknown>) =>
    apiRequest<Shift>("/api/v1/scheduling/shifts", {
      method: "POST",
      body: data,
    }),
  updateShift: (shiftId: number, data: Record<string, unknown>) =>
    apiRequest<Shift>(`/api/v1/scheduling/shifts/${shiftId}`, {
      method: "PATCH",
      body: data,
    }),
  deactivateShift: (shiftId: number) =>
    apiRequest<void>(`/api/v1/scheduling/shifts/${shiftId}`, {
      method: "DELETE",
    }),
  listHolidays: () =>
    apiRequest<SchoolHoliday[]>("/api/v1/scheduling/holidays"),
  createHoliday: (data: Record<string, unknown>) =>
    apiRequest<SchoolHoliday>("/api/v1/scheduling/holidays", {
      method: "POST",
      body: data,
    }),
  deleteHoliday: (holidayId: number) =>
    apiRequest<void>(`/api/v1/scheduling/holidays/${holidayId}`, {
      method: "DELETE",
    }),
  listLeaves: (instructor_id?: number) =>
    apiRequest<InstructorLeave[]>("/api/v1/scheduling/leaves", {
      params: { instructor_id },
    }),
  createLeave: (data: Record<string, unknown>) =>
    apiRequest<InstructorLeave>("/api/v1/scheduling/leaves", {
      method: "POST",
      body: data,
    }),
  requestLeave: (data: {
    leave_type: string;
    start_at: string;
    end_at: string;
    reason: string;
  }) =>
    apiRequest<InstructorLeave>("/api/v1/scheduling/leaves/request", {
      method: "POST",
      body: data,
    }),
  reviewLeave: (leaveId: number, approve: boolean) =>
    apiRequest<InstructorLeave>(`/api/v1/scheduling/leaves/${leaveId}/review`, {
      method: "PATCH",
      body: { approve },
    }),
};

export const lessonsApi = {
  listSkills: () => apiRequest<DrivingSkill[]>("/api/v1/lessons/skills"),
  completeLesson: (bookingId: number, data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(
      `/api/v1/lessons/bookings/${bookingId}/complete`,
      { method: "POST", body: data }
    ),
  markNoShow: (bookingId: number) =>
    apiRequest<LessonBooking>(
      `/api/v1/lessons/bookings/${bookingId}/no-show`,
      { method: "POST" }
    ),
  studentProgress: (studentId: number) =>
    apiRequest<StudentProgressReport>(
      `/api/v1/lessons/students/${studentId}/progress`
    ),
  listReviews: (student_id?: number) =>
    apiRequest<CourseReview[]>("/api/v1/lessons/reviews", {
      params: { student_id },
    }),
  submitReview: (reviewId: number, rating: number, comment?: string) =>
    apiRequest<CourseReview>(`/api/v1/lessons/reviews/${reviewId}/submit`, {
      method: "POST",
      body: { rating, comment },
    }),
};

export const assessmentsApi = {
  listCategories: () =>
    apiRequest<QuestionCategory[]>("/api/v1/assessments/categories"),
  availability: (category_id?: number) =>
    apiRequest<QuestionBankAvailability>("/api/v1/assessments/availability", {
      params: { category_id },
    }),
  listQuestionsAdmin: (category_id?: number, active_only = true) =>
    apiRequest<Record<string, unknown>[]>("/api/v1/assessments/questions", {
      params: { category_id, active_only },
    }),
  createQuestion: (data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>("/api/v1/assessments/questions", {
      method: "POST",
      body: data,
    }),
  updateQuestion: (questionId: number, data: Record<string, unknown>) =>
    apiRequest<Record<string, unknown>>(
      `/api/v1/assessments/questions/${questionId}`,
      { method: "PATCH", body: data }
    ),
  startAttempt: (data: {
    student_id?: number;
    category_id?: number;
    question_count?: number;
  }) =>
    apiRequest<AttemptStart>("/api/v1/assessments/attempts", {
      method: "POST",
      body: data,
    }),
  submitAttempt: (
    attemptId: number,
    answers: { question_id: number; selected_option: string }[]
  ) =>
    apiRequest<AttemptResult>(
      `/api/v1/assessments/attempts/${attemptId}/submit`,
      { method: "POST", body: { answers } }
    ),
  listStudentAttempts: (studentId: number) =>
    apiRequest<AttemptResult[]>(
      `/api/v1/assessments/students/${studentId}/attempts`
    ),
  getReadiness: (studentId: number) =>
    apiRequest<ReadinessAssessment>(
      `/api/v1/assessments/students/${studentId}/readiness`
    ),
  getReadinessCohort: (params?: { ready_only?: boolean; q?: string; limit?: number }) =>
    apiRequest<ReadinessAssessment[]>("/api/v1/assessments/readiness", { params }),
};

export const licensingApi = {
  listCases: (student_id?: number) =>
    apiRequest<LicenceCase[]>("/api/v1/licensing/cases", {
      params: { student_id },
    }),
  expiringAlerts: (days_ahead = 30) =>
    apiRequest<LicenceCase[]>("/api/v1/licensing/alerts/expiring", {
      params: { days_ahead },
    }),
  createCase: (data: Record<string, unknown>) =>
    apiRequest<LicenceCase>("/api/v1/licensing/cases", {
      method: "POST",
      body: data,
    }),
  recordLearnersLicence: (caseId: number, data: Record<string, unknown>) =>
    apiRequest<LicenceCase>(
      `/api/v1/licensing/cases/${caseId}/learners-licence`,
      { method: "POST", body: data }
    ),
  listRTOTests: (caseId: number) =>
    apiRequest<RTOTestAttempt[]>(
      `/api/v1/licensing/cases/${caseId}/rto-tests`
    ),
  bookRTOTest: (caseId: number, data: Record<string, unknown>) =>
    apiRequest<RTOTestAttempt>(
      `/api/v1/licensing/cases/${caseId}/rto-tests`,
      { method: "POST", body: data }
    ),
  recordRTOResult: (attemptId: number, data: Record<string, unknown>) =>
    apiRequest<RTOTestAttempt>(
      `/api/v1/licensing/rto-tests/${attemptId}/result`,
      { method: "POST", body: data }
    ),
  recordFinalLicence: (caseId: number, data: Record<string, unknown>) =>
    apiRequest<LicenceCase>(
      `/api/v1/licensing/cases/${caseId}/driving-licence`,
      { method: "POST", body: data }
    ),
};

export const documentsApi = {
  list: (params?: {
    student_id?: number;
    owner_type?: string;
    verification_status?: string;
  }) => apiRequest<DocumentRecord[]>("/api/v1/documents/", { params }),
  upload: (formData: FormData) =>
    apiRequest<DocumentRecord>("/api/v1/documents/upload", {
      method: "POST",
      formData,
    }),
  enrollmentTerms: (enrollmentId: number) =>
    apiRequest<EnrollmentTerms>(
      `/api/v1/documents/enrollments/${enrollmentId}/terms`
    ),
  esign: (
    enrollmentId: number,
    data: {
      signer_name: string;
      accepted_terms: boolean;
      terms_version: string;
      signature_channel: "student_portal" | "in_person_kiosk";
      signature_data_url: string;
    }
  ) =>
    apiRequest<DocumentRecord>(
      `/api/v1/documents/enrollments/${enrollmentId}/e-sign`,
      { method: "POST", body: data }
    ),
  verify: (docId: number, status: "verified" | "rejected", rejection_reason?: string) =>
    apiRequest<DocumentRecord>(`/api/v1/documents/${docId}/verify`, {
      method: "PATCH",
      body: { status, rejection_reason },
    }),
  kycStatus: (studentId: number) =>
    apiRequest<StudentKycStatus>(`/api/v1/documents/students/${studentId}/kyc-status`),
  download: (docId: number, filename: string) =>
    apiDownloadBlob(`/api/v1/documents/${docId}/download`, filename),
};

export const schoolSettingsApi = {
  get: () => apiRequest<SchoolSettings>("/api/v1/settings/school"),
  update: (data: Partial<Omit<SchoolSettings, "id" | "updated_by_id" | "updated_at">>) =>
    apiRequest<SchoolSettings>("/api/v1/settings/school", {
      method: "PATCH",
      body: data,
    }),
};

export const financeApi = {
  listInvoices: (params?: {
    student_id?: number;
    invoice_status?: string;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<Invoice>>("/api/v1/finance/invoices", {
      params,
    }),
  createManualInvoice: (data: Record<string, unknown>) =>
    apiRequest<Invoice>("/api/v1/finance/invoices", {
      method: "POST",
      body: data,
    }),
  createFromEnrollment: (enrollmentId: number, data?: Record<string, unknown>) =>
    apiRequest<Invoice>(
      `/api/v1/finance/invoices/from-enrollment/${enrollmentId}`,
      { method: "POST", body: data || {} }
    ),
  createFromExtraLesson: (purchaseId: number, data?: Record<string, unknown>) =>
    apiRequest<Invoice>(
      `/api/v1/finance/invoices/from-extra-lesson/${purchaseId}`,
      { method: "POST", body: data || {} }
    ),
  recordPayment: (invoiceId: number, data: Record<string, unknown>) =>
    apiRequest<PaymentRecord>(
      `/api/v1/finance/invoices/${invoiceId}/payments`,
      { method: "POST", body: data }
    ),
  refund: (invoiceId: number, data: Record<string, unknown>) =>
    apiRequest<RefundRecord>(`/api/v1/finance/invoices/${invoiceId}/refunds`, {
      method: "POST",
      body: data,
    }),
  receipt: (paymentId: number) =>
    apiRequest<{
      receipt_number: string;
      paid_at: string;
      amount_paid: string;
      payment_method: string;
      reference_number: string | null;
      invoice: Invoice;
    }>(`/api/v1/finance/payments/${paymentId}/receipt`),
  reconciliation: () =>
    apiRequest<{
      total_invoiced: string;
      total_tax_billed: string;
      total_govt_fees_billed: string;
      total_payments_collected: string;
      total_refunds: string;
      net_collected: string;
      outstanding_receivables: string;
      ledger_balances_match: boolean;
      by_payment_method: { payment_method: string; count: number; amount: string }[];
    }>("/api/v1/finance/reconciliation"),
  exportInvoicesCsv: (params?: {
    student_id?: number;
    invoice_status?: string;
  }) =>
    apiDownloadBlob(
      "/api/v1/finance/export/invoices.csv",
      "firstgear_invoices.csv",
      params
    ),
};

export const payrollApi = {
  list: (instructor_id?: number) =>
    apiRequest<PayrollRecord[]>("/api/v1/payroll/", {
      params: { instructor_id },
    }),
  generate: (data: Record<string, unknown>) =>
    apiRequest<PayrollRecord>("/api/v1/payroll/generate", {
      method: "POST",
      body: data,
    }),
  adjust: (
    payrollId: number,
    data: { adjustments_amount: string; adjustment_notes: string }
  ) =>
    apiRequest<PayrollRecord>(`/api/v1/payroll/${payrollId}/adjust`, {
      method: "PATCH",
      body: data,
    }),
  pay: (payrollId: number, payment_reference: string) =>
    apiRequest<PayrollRecord>(`/api/v1/payroll/${payrollId}/pay`, {
      method: "POST",
      body: { payment_reference },
    }),
};

export const notificationsApi = {
  list: (params?: {
    status?: string;
    event_type?: string;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<NotificationItem>>("/api/v1/notifications/", {
      params,
    }),
  processDue: () =>
    apiRequest<{
      processed: number;
      sent: number;
      retry_scheduled: number;
      failed: number;
    }>("/api/v1/notifications/process-due", { method: "POST" }),
  scanReminders: () =>
    apiRequest<{
      enqueued_lesson_reminders: number;
      enqueued_licence_alerts: number;
      enqueued_vehicle_alerts: number;
      enqueued_payment_reminders: number;
    }>("/api/v1/notifications/scan-reminders", { method: "POST" }),
  retry: (id: number) =>
    apiRequest<NotificationItem>(`/api/v1/notifications/${id}/retry`, {
      method: "POST",
    }),
  acknowledge: (id: number) =>
    apiRequest<NotificationItem>(`/api/v1/notifications/${id}/acknowledge`, {
      method: "POST",
    }),
};

export const analyticsApi = {
  dashboard: (params?: {
    period?: "daily" | "weekly" | "monthly" | "custom";
    start_date?: string;
    end_date?: string;
  }) =>
    apiRequest<OwnerDashboardData>("/api/v1/analytics/dashboard", { params }),
  instructors: (params?: { start_date?: string; end_date?: string }) =>
    apiRequest<
      {
        instructor_id: number;
        employee_code: string;
        full_name: string;
        completed_lessons: number;
        teaching_hours: string;
      }[]
    >("/api/v1/analytics/instructors", { params }),
  vehicles: (params?: { start_date?: string; end_date?: string }) =>
    apiRequest<
      {
        vehicle_id: number;
        registration_number: string;
        vehicle_type: string;
        availability_status: string;
        completed_lessons: number;
        operating_cost: string;
        breakdown_count: number;
      }[]
    >("/api/v1/analytics/vehicles", { params }),
  exportCsv: (params?: {
    period?: "daily" | "weekly" | "monthly" | "custom";
    start_date?: string;
    end_date?: string;
  }) =>
    apiDownloadBlob(
      "/api/v1/analytics/export",
      `firstgear_analytics_${params?.period || "monthly"}.csv`,
      params
    ),
};

export const auditApi = {
  list: (params?: {
    entity_type?: string;
    action?: string;
    page?: number;
    page_size?: number;
  }) =>
    apiRequest<PaginatedResponse<AuditLogItem>>("/api/v1/audit-logs/", {
      params,
    }),
};
