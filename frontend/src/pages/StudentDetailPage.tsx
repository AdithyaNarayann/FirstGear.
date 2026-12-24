import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookPlus,
  Download,
  Edit3,
  FileSignature,
  Link2Off,
  Search,
  Shield,
  UserPlus,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  authApi,
  coursesApi,
  documentsApi,
  enrollmentsApi,
  lessonsApi,
  studentsApi,
  usersApi,
} from "../api/services";
import type {
  AccountCandidate,
  Course,
  GenderPreference,
  GuardianLink,
  GuardianRelationship,
  Student,
  StudentEligibility,
  StudentLicenceStatus,
  StudentProgressReport,
} from "../types/api";
import { SignaturePadModal } from "../components/common/SignaturePadModal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  humanizeEnum,
} from "../utils/format";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Modal } from "../components/ui/Modal";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
  SelectBox,
} from "../components/ui/FormControls";

interface StudentHistoryPayload {
  student: Student;
  source_enquiry: {
    id: number;
    source: string;
    vehicle_interest: string;
    status: string;
    created_at: string;
    converted_at: string | null;
  } | null;
  enrollments: {
    id: number;
    enrollment_number: string;
    course_name: string;
    total_price: string;
    status: string;
    created_at: string;
  }[];
  lessons: {
    id: number;
    booking_number: string;
    session_type: string;
    start_time: string;
    status: string;
  }[];
  invoices: {
    id: number;
    invoice_number: string;
    total_amount: string;
    paid_amount: string;
    status: string;
  }[];
  payments: {
    id: number;
    receipt_number: string;
    amount: string;
    payment_method: string;
    paid_at: string;
  }[];
  licence_cases: {
    id: number;
    rto_office: string;
    vehicle_class: string;
    stage: string;
    ll_number: string | null;
    dl_eligibility_date: string | null;
    ll_expiry_date: string | null;
    dl_number: string | null;
  }[];
  documents: {
    id: number;
    document_type: string;
    original_filename: string;
    verification_status: string;
    created_at: string;
  }[];
}

export function StudentDetailPage() {
  const { studentId } = useParams();
  const id = Number(studentId);
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [student, setStudent] = useState<Student | null>(null);
  const [eligibility, setEligibility] = useState<StudentEligibility | null>(null);
  const [history, setHistory] = useState<StudentHistoryPayload | null>(null);
  const [progress, setProgress] = useState<StudentProgressReport | null>(null);
  const [guardians, setGuardians] = useState<GuardianLink[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [courseId, setCourseId] = useState<number | "">("");
  const [quantity, setQuantity] = useState(1);

  const [guardianOpen, setGuardianOpen] = useState(false);
  const [gForm, setGForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    relationship_type: "father" as GuardianRelationship,
    parent_user_id: "",
    is_primary: false,
    can_view_progress: true,
    can_receive_notifications: true,
    can_view_payments: false,
    can_view_bookings: true,
    can_view_documents: false,
  });

  const [accountOpen, setAccountOpen] = useState(false);
  const [accountPassword, setAccountPassword] = useState("");
  const [candidateQuery, setCandidateQuery] = useState("");
  const [candidates, setCandidates] = useState<AccountCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [existingUserId, setExistingUserId] = useState("");

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    date_of_birth: "",
    address: "",
    pickup_address: "",
    requires_pickup: false,
    has_learner_license: false,
    licence_status: "none" as StudentLicenceStatus,
    preferred_instructor_gender: "any" as GenderPreference,
    emergency_contact_name: "",
    emergency_contact_phone: "",
    is_active: true,
  });
  const [signEnrollmentId, setSignEnrollmentId] = useState<number | null>(null);
  const [modalErr, setModalErr] = useState<string | null>(null);

  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isAdmin = user?.role === "admin";

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [stu, elig, hist, prog, guards, crs] = await Promise.all([
        studentsApi.get(id),
        studentsApi.eligibility(id),
        studentsApi.history(id) as unknown as Promise<StudentHistoryPayload>,
        lessonsApi.studentProgress(id).catch(() => null),
        studentsApi.listGuardians(id).catch(() => []),
        coursesApi.list(true).catch(() => []),
      ]);
      setStudent(stu);
      setEligibility(elig);
      setHistory(hist);
      setProgress(prog);
      setGuardians(guards);
      setCourses(crs);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : "Unable to load student profile"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!Number.isNaN(id)) loadAll();
  }, [id]);

  const handleEnrol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) return;
    setModalErr(null);
    try {
      const enr = await enrollmentsApi.create({
        student_id: id,
        course_id: Number(courseId),
        quantity,
      });
      notify(`Created enrolment ${enr.enrollment_number}`);
      setEnrolOpen(false);
      loadAll();
    } catch (err) {
      setModalErr(err instanceof ApiError ? err.detail : "Enrolment failed");
    }
  };

  const handleAddGuardian = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr(null);
    try {
      await studentsApi.addGuardian(id, {
        full_name: gForm.full_name,
        phone: gForm.phone,
        email: gForm.email.trim() || undefined,
        relationship_type: gForm.relationship_type,
        parent_user_id: gForm.parent_user_id
          ? Number(gForm.parent_user_id)
          : undefined,
        is_primary: gForm.is_primary,
        can_view_progress: gForm.can_view_progress,
        can_receive_notifications: gForm.can_receive_notifications,
        can_view_payments: gForm.can_view_payments,
        can_view_bookings: gForm.can_view_bookings,
        can_view_documents: gForm.can_view_documents,
      });
      notify("Guardian linked");
      setGuardianOpen(false);
      loadAll();
    } catch (err) {
      setModalErr(
        err instanceof ApiError ? err.detail : "Failed to link guardian"
      );
    }
  };

  const loadAccountCandidates = async (search: string) => {
    setLoadingCandidates(true);
    try {
      const list = await studentsApi.accountCandidates(search.trim() || undefined);
      setCandidates(list);
    } catch {
      setCandidates([]);
    } finally {
      setLoadingCandidates(false);
    }
  };

  const openLinkAccountModal = () => {
    setModalErr(null);
    setSelectedCandidateId(null);
    setExistingUserId("");
    setAccountPassword("");
    const initSearch = student?.email || student?.full_name || "";
    setCandidateQuery(initSearch);
    setAccountOpen(true);
    void loadAccountCandidates(initSearch);
  };

  const handleCreateAndLinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    setModalErr(null);
    try {
      let uid = selectedCandidateId || (existingUserId ? Number(existingUserId) : 0);
      if (!uid) {
        if (!student.email) {
          setModalErr("Select an existing student login account or set the student's email first.");
          return;
        }
        if (accountPassword.length < 8) {
          setModalErr("Provide an initial password (min 8 chars) to provision a new login.");
          return;
        }
        if (isAdmin) {
          const createdUser = await usersApi.create({
            email: student.email,
            password: accountPassword,
            role: "student",
            full_name: student.full_name,
            phone: student.phone,
          });
          uid = createdUser.id;
        } else {
          const createdUser = await authApi.register({
            email: student.email,
            password: accountPassword,
            role: "student",
            full_name: student.full_name,
            phone: student.phone,
          });
          uid = createdUser.id;
        }
      }
      await studentsApi.linkAccount(student.id, uid);
      notify("Student login account linked");
      setAccountOpen(false);
      loadAll();
    } catch (err) {
      setModalErr(
        err instanceof ApiError ? err.detail : "Could not link login account"
      );
    }
  };

  const handleUnlinkAccount = async () => {
    if (!student) return;
    try {
      await studentsApi.unlinkAccount(student.id);
      notify("Student portal login unlinked");
      loadAll();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to unlink login", "error");
    }
  };

  const openEditProfile = () => {
    if (!student) return;
    setModalErr(null);
    setEditForm({
      full_name: student.full_name,
      phone: student.phone,
      email: student.email || "",
      date_of_birth: student.date_of_birth || "",
      address: student.address || "",
      pickup_address: student.pickup_address || "",
      requires_pickup: student.requires_pickup,
      has_learner_license: student.has_learner_license,
      licence_status: student.licence_status,
      preferred_instructor_gender: student.preferred_instructor_gender,
      emergency_contact_name: student.emergency_contact_name || "",
      emergency_contact_phone: student.emergency_contact_phone || "",
      is_active: student.is_active,
    });
    setEditOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    setModalErr(null);
    try {
      const payload: Record<string, unknown> = {
        full_name: editForm.full_name.trim(),
        phone: editForm.phone.trim(),
        requires_pickup: editForm.requires_pickup,
        has_learner_license: editForm.has_learner_license,
        licence_status: editForm.licence_status,
        preferred_instructor_gender: editForm.preferred_instructor_gender,
        is_active: editForm.is_active,
        address: editForm.address.trim() || null,
        pickup_address: editForm.pickup_address.trim() || null,
        emergency_contact_name: editForm.emergency_contact_name.trim() || null,
        emergency_contact_phone: editForm.emergency_contact_phone.trim() || null,
      };
      if (editForm.email.trim()) payload.email = editForm.email.trim();
      if (editForm.date_of_birth) payload.date_of_birth = editForm.date_of_birth;
      await studentsApi.update(student.id, payload);
      notify("Student profile updated");
      setEditOpen(false);
      loadAll();
    } catch (err) {
      setModalErr(
        err instanceof ApiError ? err.detail : "Failed to update student profile"
      );
    }
  };

  const handleToggleGuardianPermission = async (
    g: GuardianLink,
    field:
      | "can_view_progress"
      | "can_receive_notifications"
      | "can_view_payments"
      | "can_view_bookings"
      | "can_view_documents"
  ) => {
    try {
      await studentsApi.updateGuardian(id, g.guardian_id, {
        [field]: !g[field],
      });
      notify("Guardian permissions updated");
      loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleRemoveGuardian = async (guardianId: number) => {
    try {
      await studentsApi.removeGuardian(id, guardianId);
      notify("Guardian unlinked");
      loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to remove", "error");
    }
  };

  return (
    <div>
      <div className="hidden md:block mb-3">
        <button
          type="button"
          onClick={() => navigate("/students")}
          className="inline-flex items-center gap-1.5 text-xs text-[#8A8884] hover:text-[#171717] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Students
        </button>
      </div>

      <PageHeader
        breadcrumbs={["Learners", "Student Record", student?.full_name || `#${id}`]}
        title={student?.full_name || `Student #${id}`}
        subtitle={
          student
            ? `${student.phone} ${student.email ? `• ${student.email}` : ""} • Licence: ${humanizeEnum(
                student.licence_status
              )}`
            : "Loading student record..."
        }
        actions={
          isStaff &&
          student && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={openEditProfile}
                  className={btnSecondary + " flex-1 sm:flex-none !px-3 !text-[12.5px] md:!px-4 md:!text-[13.5px]"}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </button>
                {!student.user_id ? (
                  <button
                    type="button"
                    onClick={openLinkAccountModal}
                    className={btnSecondary + " flex-1 sm:flex-none !px-3 !text-[12.5px] md:!px-4 md:!text-[13.5px]"}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span className="md:hidden">Link Login</span>
                    <span className="hidden md:inline">Link Login Account</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleUnlinkAccount}
                    className={btnSecondary + " flex-1 sm:flex-none !px-3 !text-[12.5px] md:!px-4 md:!text-[13.5px]"}
                  >
                    <Link2Off className="w-3.5 h-3.5" />
                    Unlink
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setModalErr(null);
                    setGuardianOpen(true);
                  }}
                  className={btnSecondary + " flex-1 sm:flex-none !px-3 !text-[12.5px] md:!px-4 md:!text-[13.5px]"}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span className="md:hidden">Guardian</span>
                  <span className="hidden md:inline">Add Guardian</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalErr(null);
                  setEnrolOpen(true);
                }}
                className={btnPrimary + " w-full sm:w-auto"}
              >
                <BookPlus className="w-3.5 h-3.5" />
                Enrol in Course
              </button>
            </div>
          )
        }
      />

      <ErrorAlert message={error} />

      {loading && !student && (
        <div className="space-y-4">
          <div className="flex gap-1.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 w-20 rounded-[9px] bg-[#EFECE7] animate-pulse" />
            ))}
          </div>
          <div className="rounded-lg border border-[#EAE8E4] bg-white p-4 space-y-3">
            <div className="h-4 bg-[#F3F1ED] rounded animate-pulse w-1/3" />
            <div className="h-4 bg-[#F3F1ED] rounded animate-pulse w-2/3" />
            <div className="h-4 bg-[#F3F1ED] rounded animate-pulse w-1/2" />
          </div>
        </div>
      )}

      {!loading && student && history && (
        <>
          <Tabs
            activeTab={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: "Profile & History", mobileLabel: "Profile" },
              {
                id: "enrollments",
                label: "Enrolments",
                mobileLabel: "Enrolments",
                count: history.enrollments.length,
              },
              {
                id: "progress",
                label: "Progress & Lessons",
                mobileLabel: "Progress",
                count: history.lessons.length,
              },
              {
                id: "guardians",
                label: "Guardians",
                mobileLabel: "Guardians",
                count: guardians.length,
              },
              {
                id: "documents",
                label: "Documents & Billing",
                mobileLabel: "Docs & Bills",
                count: history.documents.length + history.invoices.length,
              },
            ]}
          />

          {tab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
              <div className="rounded-lg border border-[#EAE8E4] p-4 md:p-5 space-y-3 text-[13.5px] bg-white">
                <h3 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                  Learner Details & Eligibility
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 sm:gap-y-2">
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Date of Birth</span>
                  <span>
                    {formatDateIST(student.date_of_birth)}{" "}
                    {eligibility?.age_years ? `(${eligibility.age_years} yrs)` : ""}
                  </span>
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Eligibility</span>
                  <span>
                    {eligibility?.eligible_car
                      ? "Car (LMV) & Two-Wheeler"
                      : eligibility?.eligible_two_wheeler
                      ? "Two-Wheeler Only"
                      : eligibility?.notes || "Pending DOB"}
                  </span>
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Address</span>
                  <span>{student.address || "—"}</span>
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Pickup Location</span>
                  <span>
                    {student.requires_pickup
                      ? student.pickup_address || "Required"
                      : "No pickup"}
                  </span>
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Instructor Pref</span>
                  <span>{humanizeEnum(student.preferred_instructor_gender)}</span>
                  <span className="text-[12px] sm:text-[13.5px] text-[#8A8884]">Portal Account</span>
                  <span>{student.user_id ? `User #${student.user_id}` : "Unlinked"}</span>
                </div>
              </div>

              <div className="rounded-lg border border-[#EAE8E4] p-5 space-y-3 text-[13.5px] bg-white">
                <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                  Enquiry & Licence Traceability
                </h3>
                {history.source_enquiry ? (
                  <div className="border border-[#F0EDE8] rounded p-2.5 space-y-1">
                    <div className="font-medium text-[#171717]">
                      Converted from Enquiry #{history.source_enquiry.id}
                    </div>
                    <div className="text-[#8A8884]">
                      Source: {humanizeEnum(history.source_enquiry.source)} •
                      Converted:{" "}
                      {formatDateTimeIST(history.source_enquiry.converted_at)}
                    </div>
                  </div>
                ) : (
                  <p className="text-[#8A8884]">Direct student registration</p>
                )}

                {history.licence_cases.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {history.licence_cases.map((lc) => (
                      <div
                        key={lc.id}
                        className="border border-[#F0EDE8] rounded p-2.5 flex justify-between items-center"
                      >
                        <div>
                          <div className="font-medium text-[#171717]">
                            {lc.rto_office} ({lc.vehicle_class})
                          </div>
                          <div className="text-[#8A8884]">
                            LL: {lc.ll_number || "Pending"} • DL:{" "}
                            {lc.dl_number || "Pending"}
                          </div>
                        </div>
                        <StatusBadge status={lc.stage} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "enrollments" && (
            <DataTable
              rows={history.enrollments}
              keyField={(e) => e.id}
              onRowClick={() => navigate("/courses")}
              mobileRender={(e) => (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-[#171717] truncate">
                        {e.course_name}
                      </div>
                      <div className="text-[12px] font-mono text-[#73706B]">
                        {e.enrollment_number} · {formatINR(e.total_price)}
                      </div>
                    </div>
                    <StatusBadge status={e.status} />
                  </div>
                  <div className="pt-1.5 border-t border-[#F0EDE8]">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSignEnrollmentId(e.id);
                      }}
                      className={btnSecondary + " w-full !h-[40px] !text-xs"}
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Capture Signature
                    </button>
                  </div>
                </div>
              )}
              columns={[
                {
                  key: "num",
                  header: "Enrolment #",
                  render: (e) => (
                    <span className="font-medium text-[#171717]">
                      {e.enrollment_number}
                    </span>
                  ),
                },
                {
                  key: "course",
                  header: "Course",
                  render: (e) => e.course_name,
                },
                {
                  key: "price",
                  header: "Course Price",
                  render: (e) => (
                    <span className="tabular-nums">
                      {formatINR(e.total_price)}
                    </span>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (e) => <StatusBadge status={e.status} />,
                },
                {
                  key: "action",
                  header: "E-Signature",
                  render: (e) => (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSignEnrollmentId(e.id);
                      }}
                      className={btnSecondary}
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Capture Signature
                    </button>
                  ),
                },
              ]}
            />
          )}

          {tab === "progress" && (
            <div className="space-y-5">
              {progress && progress.flagged_weak_skills.length > 0 && (
                <div className="rounded-[6px] border border-[#E2DFDA] bg-[#FAF9F7] p-3.5 text-[13px] text-[#44423E]">
                  <strong>Weak Areas Flagged:</strong>{" "}
                  {progress.flagged_weak_skills.join(", ")}
                </div>
              )}
              <DataTable
                rows={progress?.evaluations || []}
                keyField={(ev) => ev.id}
                emptyTitle="No lesson evaluations yet"
                mobileRender={(ev) => (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-[#8A8884]">
                        {formatDateTimeIST(ev.recorded_at)}
                      </span>
                      <span className="font-semibold text-[#D94E34] tabular-nums text-[13px]">
                        {ev.overall_rating} / 5
                      </span>
                    </div>
                    <div className="text-[13.5px] text-[#171717]">
                      {ev.summary_notes}
                    </div>
                    {ev.recommended_next_practice && (
                      <div className="text-[11.5px] text-[#6E6C68]">
                        Next: {ev.recommended_next_practice}
                      </div>
                    )}
                  </div>
                )}
                columns={[
                  {
                    key: "date",
                    header: "Recorded",
                    render: (ev) => formatDateTimeIST(ev.recorded_at),
                  },
                  {
                    key: "rating",
                    header: "Rating",
                    render: (ev) => `${ev.overall_rating} / 5`,
                  },
                  {
                    key: "notes",
                    header: "Notes & Next Practice",
                    render: (ev) => (
                      <div>
                        <div className="text-[#171717]">{ev.summary_notes}</div>
                        {ev.recommended_next_practice && (
                          <div className="text-[11px] text-[#8A8884] mt-0.5">
                            Next: {ev.recommended_next_practice}
                          </div>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {tab === "guardians" && (
            <DataTable
              rows={guardians}
              keyField={(g) => g.guardian_id}
              emptyTitle="No guardians linked"
              mobileRender={(g) => {
                const permList: {
                  field:
                    | "can_view_progress"
                    | "can_view_bookings"
                    | "can_view_payments"
                    | "can_view_documents"
                    | "can_receive_notifications";
                  label: string;
                }[] = [
                  { field: "can_view_progress", label: "Progress" },
                  { field: "can_view_bookings", label: "Bookings" },
                  { field: "can_view_payments", label: "Payments" },
                  { field: "can_view_documents", label: "Documents" },
                  { field: "can_receive_notifications", label: "Alerts" },
                ];
                return (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-[#171717]">
                          {g.full_name}
                          {g.is_primary && (
                            <span className="ml-2 text-[11px] font-medium text-[#1D4ED8]">
                              Primary
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-[#73706B]">
                          {humanizeEnum(g.relationship_type)} · {g.phone}
                        </div>
                      </div>
                      {isStaff && (
                        <button
                          type="button"
                          onClick={() => handleRemoveGuardian(g.guardian_id)}
                          className={btnDanger + " !h-[40px] !px-3 !text-xs"}
                        >
                          Unlink
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#F0EDE8]">
                      {permList.map((p) => {
                        const enabled = g[p.field];
                        return (
                          <button
                            key={p.field}
                            type="button"
                            disabled={!isStaff}
                            onClick={() => handleToggleGuardianPermission(g, p.field)}
                            className={`fg-press min-h-[38px] px-3 py-1.5 rounded-[6px] border text-[12px] font-medium cursor-pointer ${
                              enabled
                                ? "border-[#2563EB]/35 bg-[#EFF6FF] text-[#1D4ED8]"
                                : "border-[#E2DFDA] bg-[#FAF9F7] text-[#8A8884]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }}
              columns={[
                {
                  key: "name",
                  header: "Guardian",
                  render: (g) => (
                    <div>
                      <div className="font-medium text-[#171717]">
                        {g.full_name}
                        {g.is_primary && (
                          <span className="ml-2 text-[11.5px] font-medium text-[#1D4ED8]">
                            Primary
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#8A8884]">
                        {g.phone} {g.email ? `• ${g.email}` : ""}
                      </div>
                    </div>
                  ),
                },
                {
                  key: "rel",
                  header: "Relationship",
                  render: (g) => humanizeEnum(g.relationship_type),
                },
                {
                  key: "prog",
                  header: "Visibility Permissions",
                  render: (g) => {
                    const permList: {
                      field:
                        | "can_view_progress"
                        | "can_view_bookings"
                        | "can_view_payments"
                        | "can_view_documents"
                        | "can_receive_notifications";
                      label: string;
                    }[] = [
                      { field: "can_view_progress", label: "Progress" },
                      { field: "can_view_bookings", label: "Bookings" },
                      { field: "can_view_payments", label: "Payments" },
                      { field: "can_view_documents", label: "Documents" },
                      { field: "can_receive_notifications", label: "Alerts" },
                    ];
                    return (
                      <div className="flex flex-wrap gap-1.5">
                        {permList.map((p) => {
                          const enabled = g[p.field];
                          return (
                            <button
                              key={p.field}
                              type="button"
                              disabled={!isStaff}
                              onClick={() => handleToggleGuardianPermission(g, p.field)}
                              className={`fg-press px-2 py-0.5 rounded-[4px] border text-[11px] font-medium transition-colors cursor-pointer ${
                                enabled
                                  ? "border-[#2563EB]/35 bg-[#EFF6FF] text-[#1D4ED8]"
                                  : "border-[#E2DFDA] bg-[#FAF9F7] text-[#8A8884]"
                              }`}
                              title={
                                isStaff
                                  ? `Click to toggle ${p.label}`
                                  : `${p.label}: ${enabled ? "Allowed" : "Restricted"}`
                              }
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    );
                  },
                },
                {
                  key: "actions",
                  header: "",
                  render: (g) =>
                    isStaff ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveGuardian(g.guardian_id)}
                        className={btnDanger}
                      >
                        Unlink
                      </button>
                    ) : null,
                },
              ]}
            />
          )}

          {tab === "documents" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                  Documents
                </h3>
                <DataTable
                  rows={history.documents}
                  keyField={(d) => d.id}
                  mobileRender={(d) => (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-[#171717]">
                          {humanizeEnum(d.document_type)}
                        </div>
                        <div className="text-[12px] text-[#73706B] font-mono truncate">
                          {d.original_filename}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={d.verification_status} />
                        <button
                          type="button"
                          onClick={() =>
                            documentsApi.download(d.id, d.original_filename)
                          }
                          className={btnSecondary + " !h-[40px] !w-[40px] !px-0"}
                          aria-label="Download document"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                  columns={[
                    {
                      key: "type",
                      header: "Type",
                      render: (d) => humanizeEnum(d.document_type),
                    },
                    {
                      key: "file",
                      header: "Filename",
                      render: (d) => d.original_filename,
                    },
                    {
                      key: "status",
                      header: "Status",
                      render: (d) => <StatusBadge status={d.verification_status} />,
                    },
                    {
                      key: "dl",
                      header: "",
                      render: (d) => (
                        <button
                          type="button"
                          onClick={() =>
                            documentsApi.download(d.id, d.original_filename)
                          }
                          className={btnSecondary}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      ),
                    },
                  ]}
                />
              </div>

              <div>
                <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                  Invoices
                </h3>
                <DataTable
                  rows={history.invoices}
                  keyField={(i) => i.id}
                  onRowClick={() => navigate("/finance")}
                  mobileRender={(i) => (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-medium text-[#171717]">
                          {i.invoice_number}
                        </div>
                        <div className="text-[12px] text-[#73706B] tabular-nums">
                          Total {formatINR(i.total_amount)} · Paid {formatINR(i.paid_amount)}
                        </div>
                      </div>
                      <StatusBadge status={i.status} />
                    </div>
                  )}
                  columns={[
                    {
                      key: "num",
                      header: "Invoice #",
                      render: (i) => i.invoice_number,
                    },
                    {
                      key: "total",
                      header: "Total",
                      render: (i) => formatINR(i.total_amount),
                    },
                    {
                      key: "paid",
                      header: "Paid",
                      render: (i) => formatINR(i.paid_amount),
                    },
                    {
                      key: "status",
                      header: "Status",
                      render: (i) => <StatusBadge status={i.status} />,
                    },
                  ]}
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* Enrol Modal */}
      <Modal
        open={enrolOpen}
        onClose={() => setEnrolOpen(false)}
        title="Enrol Student in Course"
        subtitle="Creates an immutable price & component snapshot"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleEnrol} className="space-y-3.5">
          <div>
            <label className={labelCls}>Course *</label>
            <SelectBox
              required
              value={courseId}
              onChange={(e) => setCourseId(Number(e.target.value))}
              className={inputCls}
            >
              <option value="">Select course...</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {formatINR(c.price)} ({humanizeEnum(c.pricing_model)})
                </option>
              ))}
            </SelectBox>
          </div>
          <div>
            <label className={labelCls}>Quantity (1 for packages, N for Refresher)</label>
            <input
              type="number"
              min={1}
              max={100}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEnrolOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Enrolment
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Guardian Modal */}
      <Modal
        open={guardianOpen}
        onClose={() => setGuardianOpen(false)}
        title="Link Guardian / Parent"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleAddGuardian} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                type="text"
                required
                value={gForm.full_name}
                onChange={(e) =>
                  setGForm({ ...gForm, full_name: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone *</label>
              <input
                type="text"
                required
                value={gForm.phone}
                onChange={(e) => setGForm({ ...gForm, phone: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Email (must match Parent user if linking)</label>
              <input
                type="email"
                value={gForm.email}
                onChange={(e) => setGForm({ ...gForm, email: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Relationship</label>
              <select
                value={gForm.relationship_type}
                onChange={(e) =>
                  setGForm({
                    ...gForm,
                    relationship_type: e.target.value as GuardianRelationship,
                  })
                }
                className={inputCls}
              >
                <option value="father">Father</option>
                <option value="mother">Mother</option>
                <option value="legal_guardian">Legal Guardian</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Existing Parent User ID (Optional)</label>
            <input
              type="number"
              value={gForm.parent_user_id}
              onChange={(e) =>
                setGForm({ ...gForm, parent_user_id: e.target.value })
              }
              placeholder="Leave blank if no portal login yet"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.is_primary}
                onChange={(e) =>
                  setGForm({ ...gForm, is_primary: e.target.checked })
                }
              />
              Primary Guardian
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.can_view_progress}
                onChange={(e) =>
                  setGForm({ ...gForm, can_view_progress: e.target.checked })
                }
              />
              View Progress
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.can_view_bookings}
                onChange={(e) =>
                  setGForm({ ...gForm, can_view_bookings: e.target.checked })
                }
              />
              View Bookings
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.can_view_payments}
                onChange={(e) =>
                  setGForm({ ...gForm, can_view_payments: e.target.checked })
                }
              />
              View Payments
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.can_view_documents}
                onChange={(e) =>
                  setGForm({ ...gForm, can_view_documents: e.target.checked })
                }
              />
              View Documents
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={gForm.can_receive_notifications}
                onChange={(e) =>
                  setGForm({
                    ...gForm,
                    can_receive_notifications: e.target.checked,
                  })
                }
              />
              Receive Alerts
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGuardianOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Link Guardian
            </button>
          </div>
        </form>
      </Modal>

      {/* Link Login Account Modal (Searchable Student Users + Provision) */}
      <Modal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Link Student Portal Login"
        subtitle="Select an existing unlinked Student user by email/name or create a new portal login"
        maxWidth="max-w-xl"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleCreateAndLinkAccount} className="space-y-4">
          <div className="space-y-2">
            <label className={labelCls}>Search Unlinked Student Users</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={candidateQuery}
                onChange={(e) => setCandidateQuery(e.target.value)}
                placeholder="Search by email or full name..."
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => void loadAccountCandidates(candidateQuery)}
                className={btnSecondary}
              >
                <Search className="w-3.5 h-3.5" /> Search
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto rounded-[6px] border border-[#EAE8E4] divide-y divide-[#EAE8E4] bg-[#FAF9F7]">
              {loadingCandidates ? (
                <div className="p-3 text-xs text-[#8A8884]">Searching accounts...</div>
              ) : candidates.length === 0 ? (
                <div className="p-3 text-xs text-[#8A8884]">
                  No unlinked student accounts match this search. Provision a new login below.
                </div>
              ) : (
                candidates.map((c) => {
                  const chosen = selectedCandidateId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setSelectedCandidateId(chosen ? null : c.id)
                      }
                      className={`fg-press w-full text-left px-3 py-2 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        chosen
                          ? "bg-[#EFF6FF]/65 text-[#171717] font-medium"
                          : "hover:bg-white text-[#44423E]"
                      }`}
                    >
                      <div>
                        <div className="font-medium text-[#171717]">{c.full_name}</div>
                        <div className="text-[11px] text-[#73706B]">{c.email}</div>
                      </div>
                      <span
                        className={`text-[11.5px] font-medium ${
                          chosen ? "text-[#1D4ED8]" : "text-[#8A8884]"
                        }`}
                      >
                        {chosen ? "Selected" : "Select"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {!selectedCandidateId && (
            <div className="pt-2 border-t border-[#EAE8E4] space-y-2">
              <label className={labelCls}>
                Or Provision New Student Login ({student?.email || "set student email first"})
              </label>
              <input
                type="password"
                minLength={8}
                value={accountPassword}
                onChange={(e) => setAccountPassword(e.target.value)}
                placeholder="Initial password (min 8 chars, mixed case + digit)"
                className={inputCls}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccountOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Link Account
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Student Profile Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit Student Profile${student ? `: ${student.full_name}` : ""}`}
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleSaveProfile} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                type="text"
                required
                value={editForm.full_name}
                onChange={(e) =>
                  setEditForm({ ...editForm, full_name: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone *</label>
              <input
                type="text"
                required
                value={editForm.phone}
                onChange={(e) =>
                  setEditForm({ ...editForm, phone: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) =>
                  setEditForm({ ...editForm, email: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Date of Birth</label>
              <input
                type="date"
                value={editForm.date_of_birth}
                onChange={(e) =>
                  setEditForm({ ...editForm, date_of_birth: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Licence Status</label>
              <SelectBox
                value={editForm.licence_status}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    licence_status: e.target.value as StudentLicenceStatus,
                  })
                }
                className={inputCls}
              >
                <option value="none">None</option>
                <option value="ll_applied">LL Applied</option>
                <option value="ll_issued">LL Issued</option>
                <option value="dl_applied">DL Applied</option>
                <option value="dl_issued">DL Issued</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Instructor Preference</label>
              <SelectBox
                value={editForm.preferred_instructor_gender}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    preferred_instructor_gender: e.target
                      .value as GenderPreference,
                  })
                }
                className={inputCls}
              >
                <option value="any">Any Instructor</option>
                <option value="female">Woman Instructor Preferred</option>
                <option value="male">Male Instructor Preferred</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Residential Address</label>
              <input
                type="text"
                value={editForm.address}
                onChange={(e) =>
                  setEditForm({ ...editForm, address: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Pickup Address</label>
              <input
                type="text"
                value={editForm.pickup_address}
                onChange={(e) =>
                  setEditForm({ ...editForm, pickup_address: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Emergency Contact Name</label>
              <input
                type="text"
                value={editForm.emergency_contact_name}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    emergency_contact_name: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Emergency Contact Phone</label>
              <input
                type="text"
                value={editForm.emergency_contact_phone}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    emergency_contact_phone: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.requires_pickup}
                onChange={(e) =>
                  setEditForm({ ...editForm, requires_pickup: e.target.checked })
                }
              />
              Requires Home Pickup
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.has_learner_license}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    has_learner_license: e.target.checked,
                  })
                }
              />
              Holds Learner Licence
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.is_active}
                onChange={(e) =>
                  setEditForm({ ...editForm, is_active: e.target.checked })
                }
              />
              Active Student Record
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Profile
            </button>
          </div>
        </form>
      </Modal>

      <SignaturePadModal
        open={Boolean(signEnrollmentId)}
        enrollmentId={signEnrollmentId}
        isStaffKiosk={isStaff}
        defaultSignerName={student?.full_name || ""}
        onClose={() => setSignEnrollmentId(null)}
        onSigned={() => {
          notify("Enrolment agreement signed and recorded");
          loadAll();
        }}
      />
    </div>
  );
}
