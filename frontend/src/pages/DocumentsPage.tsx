import { useEffect, useState } from "react";
import { CheckCircle2, Download, FileSignature, Upload, XCircle } from "lucide-react";
import {
  documentsApi,
  enrollmentsApi,
  fleetApi,
  instructorsApi,
  studentsApi,
} from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
import { DataTable, type Column } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Modal } from "../components/ui/Modal";
import { SignaturePadModal } from "../components/common/SignaturePadModal";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
  SelectBox,
} from "../components/ui/FormControls";
import { formatDateIST, formatDateTimeIST, humanizeEnum } from "../utils/format";
import type {
  DocumentRecord,
  Enrollment,
  Instructor,
  Student,
  StudentKycStatus,
  Vehicle,
} from "../types/api";

const DOC_TYPES = [
  "identity_proof",
  "address_proof",
  "photograph",
  "learners_licence",
  "driving_licence",
  "signed_enrolment_form",
  "vehicle_insurance",
  "vehicle_rc",
  "vehicle_puc",
  "other",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const canUpload =
    isStaff || user?.role === "student" || user?.role === "instructor";

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);

  const [statusFilter, setStatusFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    owner_type: "student",
    owner_id: "",
    document_type: "identity_proof",
    expiry_date: "",
    notes: "",
  });
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [kycStudentId, setKycStudentId] = useState("");
  const [kycStatus, setKycStatus] = useState<StudentKycStatus | null>(null);
  const [uploadKycStatus, setUploadKycStatus] = useState<StudentKycStatus | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // E-sign modal state
  const [esignPickOpen, setEsignPickOpen] = useState(false);
  const [esignPadOpen, setEsignPadOpen] = useState(false);
  const [esignEnrollmentId, setEsignEnrollmentId] = useState<string>("");

  // Verify / Reject modal
  const [verifyTarget, setVerifyTarget] = useState<DocumentRecord | null>(null);
  const [verifyDecision, setVerifyDecision] = useState<"verified" | "rejected">(
    "verified"
  );
  const [rejectionReason, setRejectionReason] = useState("");

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await documentsApi.list({
        verification_status: statusFilter || undefined,
        owner_type: ownerFilter || undefined,
      });
      setDocs(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load documents");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocs();
  }, [statusFilter, ownerFilter]);

  useEffect(() => {
    Promise.all([
      studentsApi.list({ page_size: 100 }).catch(() => ({ items: [] as Student[] })),
      enrollmentsApi.list({ page_size: 100 }).catch(() => ({ items: [] as Enrollment[] })),
      isStaff
        ? fleetApi.listVehicles({ page_size: 100 }).catch(() => ({ items: [] as Vehicle[] }))
        : Promise.resolve({ items: [] as Vehicle[] }),
      isStaff
        ? instructorsApi.list({ page_size: 100 }).catch(() => ({ items: [] as Instructor[] }))
        : Promise.resolve({ items: [] as Instructor[] }),
    ]).then(([st, en, veh, inst]) => {
      setStudents(st.items);
      setEnrollments(en.items);
      setVehicles(veh.items);
      setInstructors(inst.items);
      if (st.items.length > 0) {
        const firstId = String(st.items[0].id);
        setUploadForm((f) => ({ ...f, owner_id: firstId }));
        setKycStudentId(firstId);
      }
      if (en.items.length > 0) {
        setEsignEnrollmentId(String(en.items[0].id));
      }
    });
  }, [isStaff]);

  useEffect(() => {
    if (!kycStudentId) {
      setKycStatus(null);
      return;
    }
    documentsApi
      .kycStatus(Number(kycStudentId))
      .then(setKycStatus)
      .catch(() => setKycStatus(null));
  }, [kycStudentId, docs.length]);

  useEffect(() => {
    if (uploadForm.owner_type !== "student" || !uploadForm.owner_id) {
      setUploadKycStatus(null);
      return;
    }
    documentsApi
      .kycStatus(Number(uploadForm.owner_id))
      .then(setUploadKycStatus)
      .catch(() => setUploadKycStatus(null));
  }, [uploadForm.owner_type, uploadForm.owner_id, uploadOpen]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setModalError("Please select a file (.pdf, .png, .jpg, .jpeg, .webp)");
      return;
    }
    setSaving(true);
    setModalError(null);
    try {
      const fd = new FormData();
      fd.append("owner_type", uploadForm.owner_type);
      fd.append("owner_id", uploadForm.owner_id);
      fd.append("document_type", uploadForm.document_type);
      if (uploadForm.expiry_date) fd.append("expiry_date", uploadForm.expiry_date);
      if (uploadForm.notes) fd.append("notes", uploadForm.notes);
      if (replaceExisting) fd.append("replace_existing", "true");
      fd.append("file", selectedFile);

      await documentsApi.upload(fd);
      notify("Document uploaded successfully", "success");
      setUploadOpen(false);
      setReplaceExisting(false);
      setSelectedFile(null);
      await loadDocs();
      if (kycStudentId) {
        documentsApi.kycStatus(Number(kycStudentId)).then(setKycStatus).catch(() => {});
      }
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "Upload failed");
    } finally {
      setSaving(false);
    }
  };

  const openESignFlow = () => {
    setModalError(null);
    if (enrollments.length === 1) {
      setEsignEnrollmentId(String(enrollments[0].id));
      setEsignPadOpen(true);
    } else {
      if (!esignEnrollmentId && enrollments.length > 0) {
        setEsignEnrollmentId(String(enrollments[0].id));
      }
      setEsignPickOpen(true);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setSaving(true);
    setModalError(null);
    try {
      await documentsApi.verify(
        verifyTarget.id,
        verifyDecision,
        verifyDecision === "rejected" ? rejectionReason : undefined
      );
      notify(`Document ${verifyDecision}`, "success");
      setVerifyTarget(null);
      setRejectionReason("");
      await loadDocs();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "Verification update failed");
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    try {
      await documentsApi.download(doc.id, doc.original_filename);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Download failed", "error");
    }
  };

  const ownerOptions = () => {
    if (uploadForm.owner_type === "student") {
      return students.map((s) => ({
        id: s.id,
        label: `${s.full_name} (${s.phone})`,
      }));
    }
    if (uploadForm.owner_type === "vehicle") {
      return vehicles.map((v) => ({
        id: v.id,
        label: `${v.registration_number} (${v.brand} ${v.model})`,
      }));
    }
    if (uploadForm.owner_type === "instructor") {
      return instructors.map((i) => ({
        id: i.id,
        label: `${i.full_name} (${i.employee_code})`,
      }));
    }
    return enrollments.map((en) => ({
      id: en.id,
      label: `${en.enrollment_number} — ${en.course_name_snapshot}`,
    }));
  };

  const cols: Column<DocumentRecord>[] = [
    {
      key: "doc",
      header: "Document",
      render: (d) => (
        <div>
          <div className="font-medium text-[#171717]">
            {humanizeEnum(d.document_type)}
          </div>
          <div className="text-xs text-[#8A8884] font-mono">
            {d.original_filename} · {formatBytes(d.file_size_bytes)}
          </div>
          {d.signer_name && (
            <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#57544F]">
              <span className="px-1.5 py-0.5 rounded bg-[#FAF9F7] border border-[#E2DFDA]">
                Signed by: {d.signer_name}
              </span>
              {d.terms_version && (
                <span className="px-1.5 py-0.5 rounded bg-[#FAF9F7] border border-[#E2DFDA]">
                  Terms {d.terms_version}
                </span>
              )}
              {d.signature_channel && (
                <span className="px-1.5 py-0.5 rounded bg-[#FAF9F7] border border-[#E2DFDA]">
                  {humanizeEnum(d.signature_channel)}
                </span>
              )}
              {d.signed_at && (
                <span className="px-1.5 py-0.5 rounded bg-[#FAF9F7] border border-[#E2DFDA]">
                  {formatDateTimeIST(d.signed_at)}
                </span>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "owner",
      header: "Record",
      render: (d) => (
        <span className="text-xs text-[#57544F]">
          {humanizeEnum(d.owner_type)} #{d.owner_id}
        </span>
      ),
    },
    {
      key: "expiry",
      header: "Expiry",
      render: (d) => (
        <span className="text-xs text-[#8A8884]">
          {formatDateIST(d.expiry_date)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Verification",
      render: (d) => (
        <div>
          <StatusBadge status={d.verification_status} />
          {d.rejection_reason && (
            <div className="text-[11px] text-[#B5503A] mt-0.5">
              {d.rejection_reason}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "uploaded",
      header: "Uploaded",
      render: (d) => (
        <span className="text-xs text-[#8A8884]">
          {formatDateTimeIST(d.created_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (d) => (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleDownload(d);
            }}
            className="fg-press text-xs font-medium text-[#2563EB] hover:text-[#D94E34] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download
          </button>
          {isStaff && d.verification_status === "pending" && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setModalError(null);
                setVerifyDecision("verified");
                setVerifyTarget(d);
              }}
              className="fg-press text-xs font-medium text-[#157347] hover:underline cursor-pointer"
            >
              Review
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Compliance", "Documents & E-Sign"]}
        title="Documents & Verification"
        subtitle="Authenticated document storage without exposing internal filesystem keys."
        actions={
          <div className="flex items-center gap-2">
            {(isStaff || user?.role === "student") && enrollments.length > 0 && (
              <button
                type="button"
                onClick={openESignFlow}
                className={btnSecondary}
              >
                <FileSignature className="w-4 h-4" /> E-Sign Enrolment
              </button>
            )}
            {canUpload && (
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setUploadOpen(true);
                }}
                className={btnPrimary}
              >
                <Upload className="w-4 h-4" /> Upload Document
              </button>
            )}
          </div>
        }
      />

      <KpiStrip
        items={[
          {
            label: "Visible Documents",
            value: docs.length,
            icon: <FileSignature className="w-4 h-4" />,
          },
          {
            label: "Verified",
            value: docs.filter((d) => d.verification_status === "verified").length,
            icon: <CheckCircle2 className="w-4 h-4" />,
          },
          {
            label: "Pending Review",
            value: docs.filter((d) => d.verification_status === "pending").length,
            icon: <Upload className="w-4 h-4" />,
          },
          {
            label: "Rejected",
            value: docs.filter((d) => d.verification_status === "rejected").length,
            icon: <XCircle className="w-4 h-4" />,
          },
        ]}
      />

      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 my-4">
        <div className="grid grid-cols-2 sm:flex gap-2">
          <SelectBox
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[140px] px-3.5 text-[15px] md:text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </SelectBox>
          <SelectBox
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[140px] px-3.5 text-[15px] md:text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
          >
            <option value="">All Types</option>
            <option value="student">Student</option>
            <option value="enrollment">Enrolment</option>
            <option value="vehicle">Vehicle</option>
            <option value="instructor">Instructor</option>
          </SelectBox>
        </div>
        {students.length > 0 && (
          <SelectBox
            value={kycStudentId}
            onChange={(e) => setKycStudentId(e.target.value)}
            className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[240px] sm:max-w-[340px] max-w-full px-3.5 text-[15px] md:text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
          >
            <option value="">Check Learner KYC Checklist...</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                KYC: {s.full_name} ({s.phone})
              </option>
            ))}
          </SelectBox>
        )}
      </div>

      {kycStatus && (
        <div className="mb-4 rounded-[8px] border border-[#EAE8E4] bg-white p-3.5 md:p-4 fg-animate-fade">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="text-[13px] font-semibold text-[#171717]">
              KYC Readiness — {kycStatus.student_name}
            </div>
            <StatusBadge
              status={kycStatus.ready_for_enrolment_kyc ? "verified" : "pending"}
              label={
                kycStatus.ready_for_enrolment_kyc
                  ? "Core KYC Valid"
                  : "KYC Needed"
              }
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {kycStatus.slots.map((slot, idx) => (
              <div
                key={slot.document_type}
                className={`rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] px-3 py-2 text-xs ${
                  kycStatus.slots.length % 2 === 1 && idx === kycStatus.slots.length - 1
                    ? "col-span-2 sm:col-span-1 flex items-center justify-between sm:block"
                    : ""
                }`}
              >
                <div className="font-medium text-[#171717] truncate">{slot.label}</div>
                <div className="mt-1 sm:mt-1 flex items-center justify-between gap-1.5 shrink-0">
                  <span
                    className={`text-[11.5px] font-medium ${
                      slot.status === "valid"
                        ? "text-[#157347]"
                        : slot.status === "pending"
                        ? "text-[#B45309]"
                        : slot.status === "expired" || slot.status === "rejected"
                        ? "text-[#C23B2B]"
                        : "text-[#8A8884]"
                    }`}
                  >
                    {slot.status === "valid"
                      ? "Valid (Reuse)"
                      : humanizeEnum(slot.status)}
                  </span>
                  {slot.document_id && (
                    <span className="font-mono text-[11px] text-[#8A8884]">
                      #{slot.document_id}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorAlert message={error} />
        </div>
      )}

      <DataTable
        columns={cols}
        rows={docs}
        keyField={(d) => d.id}
        loading={loading}
        emptyTitle="No documents uploaded"
        emptySubtitle="Upload identity proof, photographs, or RTO documents to begin verification."
        mobileRender={(d) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[14.5px] text-[#171717]">
                  {humanizeEnum(d.document_type)}
                </div>
                <div className="text-[12px] text-[#73706B] font-mono truncate">
                  {d.original_filename} · {formatBytes(d.file_size_bytes)}
                </div>
              </div>
              <StatusBadge status={d.verification_status} />
            </div>
            {d.rejection_reason && (
              <div className="text-[11.5px] text-[#B5503A]">
                {d.rejection_reason}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EDE8] text-[12px]">
              <span className="text-[#6E6C68]">
                {humanizeEnum(d.owner_type)} #{d.owner_id}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownload(d)}
                  className="fg-press min-h-[40px] px-3 py-1.5 rounded-[6px] border border-[#E2DFDA] bg-[#FAF9F7] active:bg-[#F0EDE8] text-[12px] font-medium text-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                {isStaff && d.verification_status === "pending" && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null);
                      setVerifyDecision("verified");
                      setVerifyTarget(d);
                    }}
                    className="fg-press min-h-[40px] px-3 py-1.5 rounded-[6px] border border-[#D5E6DC] bg-[#F2FBF6] active:bg-[#E4F7EC] text-[12px] font-medium text-[#157347] inline-flex items-center cursor-pointer"
                  >
                    Review
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      />

      {/* Upload Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload Document"
        subtitle="Allowed formats: PDF, PNG, JPG, JPEG, WEBP (up to 5 MB)."
      >
        <form onSubmit={handleUpload} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Owner Type *</label>
              <select
                value={uploadForm.owner_type}
                onChange={(e) => {
                  const nextType = e.target.value;
                  let defaultId = "";
                  if (nextType === "student" && students[0]) defaultId = String(students[0].id);
                  if (nextType === "vehicle" && vehicles[0]) defaultId = String(vehicles[0].id);
                  if (nextType === "instructor" && instructors[0])
                    defaultId = String(instructors[0].id);
                  if (nextType === "enrollment" && enrollments[0])
                    defaultId = String(enrollments[0].id);
                  setUploadForm((f) => ({
                    ...f,
                    owner_type: nextType,
                    owner_id: defaultId,
                  }));
                }}
                className={inputCls}
              >
                <option value="student">Student</option>
                <option value="enrollment">Enrolment</option>
                {isStaff && <option value="vehicle">Vehicle</option>}
                {(isStaff || user?.role === "instructor") && (
                  <option value="instructor">Instructor</option>
                )}
              </select>
            </div>
            <div>
              <label className={labelCls}>Target Record *</label>
              {ownerOptions().length > 0 ? (
                <SelectBox
                  required
                  value={uploadForm.owner_id}
                  onChange={(e) =>
                    setUploadForm((f) => ({ ...f, owner_id: e.target.value }))
                  }
                  className={inputCls}
                >
                  <option value="">Select record</option>
                  {ownerOptions().map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </SelectBox>
              ) : (
                <input
                  required
                  type="number"
                  value={uploadForm.owner_id}
                  onChange={(e) =>
                    setUploadForm((f) => ({ ...f, owner_id: e.target.value }))
                  }
                  placeholder="Record ID"
                  className={inputCls}
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Document Type *</label>
              <select
                value={uploadForm.document_type}
                onChange={(e) => {
                  setUploadForm((f) => ({ ...f, document_type: e.target.value }));
                  setReplaceExisting(false);
                }}
                className={inputCls}
              >
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {humanizeEnum(t)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Expiry Date (Optional)</label>
              <input
                type="date"
                value={uploadForm.expiry_date}
                onChange={(e) =>
                  setUploadForm((f) => ({ ...f, expiry_date: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>

          {(() => {
            if (uploadForm.owner_type !== "student" || !uploadKycStatus) return null;
            const slot = uploadKycStatus.slots.find(
              (s) => s.document_type === uploadForm.document_type
            );
            if (!slot || slot.status !== "valid") return null;
            return (
              <div className="rounded-[6px] border border-[#EAE8E4] border-l-[3px] border-l-[#157347] bg-[#FAF9F7] p-3 text-xs text-[#157347] space-y-2">
                <div>
                  Valid verified {slot.label} (Document #{slot.document_id}
                  {slot.expiry_date ? `, expires ${formatDateIST(slot.expiry_date)}` : ""}) is already available for reuse — no need to re-collect it from the learner.
                </div>
                <label className="flex items-center gap-2 text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                  />
                  Replace existing verified document anyway
                </label>
              </div>
            );
          })()}

          <div>
            <label className={labelCls}>File *</label>
            <input
              required
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-[#57544F] file:mr-3 file:py-1.5 file:px-3 file:rounded-[4px] file:border file:border-[#E2DFDA] file:bg-[#FAF9F7] file:text-[#171717] hover:file:bg-[#F3F1ED]"
            />
          </div>

          <div>
            <label className={labelCls}>Notes</label>
            <input
              value={uploadForm.notes}
              onChange={(e) =>
                setUploadForm((f) => ({ ...f, notes: e.target.value }))
              }
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Uploading..." : "Upload File"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Enrolment Selector Modal for Canvas E-Sign */}
      <Modal
        open={esignPickOpen}
        onClose={() => setEsignPickOpen(false)}
        title="Select Enrolment to Sign"
      >
        <div className="space-y-3">
          <div>
            <label className={labelCls}>Enrolment *</label>
            <SelectBox
              required
              value={esignEnrollmentId}
              onChange={(e) => setEsignEnrollmentId(e.target.value)}
              className={inputCls}
            >
              {enrollments.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.enrollment_number} — {en.student_name || `Student #${en.student_id}`} ({en.course_name_snapshot})
                </option>
              ))}
            </SelectBox>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEsignPickOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!esignEnrollmentId}
              onClick={() => {
                setEsignPickOpen(false);
                setEsignPadOpen(true);
              }}
              className={btnPrimary}
            >
              Open Signature Pad
            </button>
          </div>
        </div>
      </Modal>

      <SignaturePadModal
        open={esignPadOpen}
        enrollmentId={esignEnrollmentId ? Number(esignEnrollmentId) : null}
        isStaffKiosk={isStaff}
        defaultSignerName={
          enrollments.find((x) => String(x.id) === esignEnrollmentId)
            ?.student_name ||
          user?.full_name ||
          ""
        }
        onClose={() => setEsignPadOpen(false)}
        onSigned={() => {
          notify("Enrolment form signed and stored", "success");
          void loadDocs();
        }}
      />

      {/* Verify/Reject Modal */}
      <Modal
        open={!!verifyTarget}
        onClose={() => setVerifyTarget(null)}
        title={`Verify Document — ${
          verifyTarget ? humanizeEnum(verifyTarget.document_type) : ""
        }`}
      >
        <form onSubmit={handleVerify} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Decision</label>
            <select
              value={verifyDecision}
              onChange={(e) =>
                setVerifyDecision(e.target.value as "verified" | "rejected")
              }
              className={inputCls}
            >
              <option value="verified">Approve & Verify</option>
              <option value="rejected">Reject Document</option>
            </select>
          </div>
          {verifyDecision === "rejected" && (
            <div>
              <label className={labelCls}>Rejection Reason *</label>
              <input
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Blurry scan, please re-upload clear Aadhaar copy"
                className={inputCls}
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVerifyTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={verifyDecision === "rejected" ? btnDanger : btnPrimary}
            >
              {saving ? "Saving..." : "Submit Decision"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
