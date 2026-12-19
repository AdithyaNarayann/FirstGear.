import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookPlus,
  Download,
  FileSignature,
  Shield,
  UserPlus,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  coursesApi,
  documentsApi,
  enrollmentsApi,
  lessonsApi,
  studentsApi,
  usersApi,
} from "../api/services";
import type {
  Course,
  GuardianLink,
  GuardianRelationship,
  Student,
  StudentEligibility,
  StudentProgressReport,
} from "../types/api";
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
  });

  const [accountOpen, setAccountOpen] = useState(false);
  const [accountPassword, setAccountPassword] = useState("");
  const [existingUserId, setExistingUserId] = useState("");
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

  const handleCreateAndLinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    setModalErr(null);
    try {
      let uid = existingUserId ? Number(existingUserId) : 0;
      if (!uid) {
        if (!student.email) {
          setModalErr("Student email must be set before creating a login account");
          return;
        }
        const createdUser = await usersApi.create({
          email: student.email,
          password: accountPassword,
          role: "student",
          full_name: student.full_name,
          phone: student.phone,
        });
        uid = createdUser.id;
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

  const handleToggleGuardianProgress = async (g: GuardianLink) => {
    try {
      await studentsApi.updateGuardian(id, g.guardian_id, {
        can_view_progress: !g.can_view_progress,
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

  const handleESign = async (enrollmentId: number) => {
    if (!student) return;
    try {
      await documentsApi.esign(enrollmentId, student.full_name);
      notify("Enrolment form e-signed");
      loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "E-sign failed", "error");
    }
  };

  return (
    <div>
      <div className="mb-3">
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
            <>
              {isAdmin && !student.user_id && (
                <button
                  type="button"
                  onClick={() => {
                    setModalErr(null);
                    setAccountOpen(true);
                  }}
                  className={btnSecondary}
                >
                  <Shield className="w-3.5 h-3.5" />
                  Link Login Account
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setModalErr(null);
                  setGuardianOpen(true);
                }}
                className={btnSecondary}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Guardian
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalErr(null);
                  setEnrolOpen(true);
                }}
                className={btnPrimary}
              >
                <BookPlus className="w-3.5 h-3.5" />
                Enrol in Course
              </button>
            </>
          )
        }
      />

      <ErrorAlert message={error} />

      {!loading && student && history && (
        <>
          <Tabs
            activeTab={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: "Profile & History" },
              {
                id: "enrollments",
                label: "Enrolments",
                count: history.enrollments.length,
              },
              {
                id: "progress",
                label: "Progress & Lessons",
                count: history.lessons.length,
              },
              {
                id: "guardians",
                label: "Guardians",
                count: guardians.length,
              },
              {
                id: "documents",
                label: "Documents & Billing",
                count: history.documents.length + history.invoices.length,
              },
            ]}
          />

          {tab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-lg border border-[#EAE8E4] p-5 space-y-3 text-[13.5px] bg-white">
                <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                  Learner Details & Eligibility
                </h3>
                <div className="grid grid-cols-2 gap-y-2">
                  <span className="text-[#8A8884]">Date of Birth</span>
                  <span>
                    {formatDateIST(student.date_of_birth)}{" "}
                    {eligibility?.age_years ? `(${eligibility.age_years} yrs)` : ""}
                  </span>
                  <span className="text-[#8A8884]">Eligibility</span>
                  <span>
                    {eligibility?.eligible_car
                      ? "Car (LMV) & Two-Wheeler"
                      : eligibility?.eligible_two_wheeler
                      ? "Two-Wheeler Only"
                      : eligibility?.notes || "Pending DOB"}
                  </span>
                  <span className="text-[#8A8884]">Address</span>
                  <span>{student.address || "—"}</span>
                  <span className="text-[#8A8884]">Pickup Location</span>
                  <span>
                    {student.requires_pickup
                      ? student.pickup_address || "Required"
                      : "No pickup"}
                  </span>
                  <span className="text-[#8A8884]">Instructor Pref</span>
                  <span>{humanizeEnum(student.preferred_instructor_gender)}</span>
                  <span className="text-[#8A8884]">Portal Account</span>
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
                        handleESign(e.id);
                      }}
                      className={btnSecondary}
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Record E-Sign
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
              columns={[
                {
                  key: "name",
                  header: "Guardian",
                  render: (g) => (
                    <div>
                      <div className="font-medium text-[#171717]">
                        {g.full_name}{" "}
                        {g.is_primary && (
                          <span className="ml-1.5 text-[11px] px-2 py-0.5 rounded-[4px] border border-[#E2DFDA] bg-white text-[#171717]">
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
                  header: "Can View Progress",
                  render: (g) => (
                    <button
                      type="button"
                      disabled={!isStaff}
                      onClick={() => handleToggleGuardianProgress(g)}
                      className="cursor-pointer"
                    >
                      <StatusBadge
                        status={g.can_view_progress ? "active" : "inactive"}
                        label={g.can_view_progress ? "Allowed" : "Restricted"}
                      />
                    </button>
                  ),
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
            <select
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
            </select>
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
          <div className="grid grid-cols-2 gap-3">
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
          <div className="flex flex-wrap gap-4 pt-1">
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
              Can View Progress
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
              Receive Notifications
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

      {/* Link Login Account Modal */}
      <Modal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Link Student Login Account"
        subtitle="Create a new STUDENT user matching the student's email or link an existing User ID"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleCreateAndLinkAccount} className="space-y-3">
          <div>
            <label className={labelCls}>Existing User ID (Optional)</label>
            <input
              type="number"
              value={existingUserId}
              onChange={(e) => setExistingUserId(e.target.value)}
              placeholder="Leave empty to create new user for student email"
              className={inputCls}
            />
          </div>
          {!existingUserId && (
            <div>
              <label className={labelCls}>
                Initial Password for {student?.email || "(missing email)"} *
              </label>
              <input
                type="password"
                required={!existingUserId}
                minLength={8}
                value={accountPassword}
                onChange={(e) => setAccountPassword(e.target.value)}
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
    </div>
  );
}
