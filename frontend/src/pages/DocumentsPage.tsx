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
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";
import { formatDateIST, formatDateTimeIST, humanizeEnum } from "../utils/format";
import type {
  DocumentRecord,
  Enrollment,
  Instructor,
  Student,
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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // E-sign modal
  const [esignOpen, setEsignOpen] = useState(false);
  const [esignForm, setEsignForm] = useState({
    enrollment_id: "",
    signer_name: user?.full_name || "",
  });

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
        setUploadForm((f) => ({ ...f, owner_id: String(st.items[0].id) }));
      }
      if (en.items.length > 0) {
        setEsignForm((f) => ({ ...f, enrollment_id: String(en.items[0].id) }));
      }
    });
  }, [isStaff]);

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
      fd.append("file", selectedFile);

      await documentsApi.upload(fd);
      notify("Document uploaded successfully", "success");
      setUploadOpen(false);
      setSelectedFile(null);
      await loadDocs();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "Upload failed");
    } finally {
      setSaving(false);
    }
  };

  const handleESign = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    try {
      await documentsApi.esign(
        Number(esignForm.enrollment_id),
        esignForm.signer_name
      );
      notify("Enrolment form signed and stored", "success");
      setEsignOpen(false);
      await loadDocs();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "E-signature failed");
    } finally {
      setSaving(false);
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
            className="text-xs font-medium text-[#B5503A] hover:underline inline-flex items-center gap-1"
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
              className="text-xs font-medium text-[#2F6B45] hover:underline"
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
                onClick={() => {
                  setModalError(null);
                  setEsignOpen(true);
                }}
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
          { label: "Visible Documents", value: docs.length },
          {
            label: "Verified",
            value: docs.filter((d) => d.verification_status === "verified").length,
            icon: <CheckCircle2 className="w-4 h-4" />,
          },
          {
            label: "Pending Review",
            value: docs.filter((d) => d.verification_status === "pending").length,
          },
          {
            label: "Rejected",
            value: docs.filter((d) => d.verification_status === "rejected").length,
            icon: <XCircle className="w-4 h-4" />,
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2.5 my-4">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 px-3.5 text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
        >
          <option value="">All Verification States</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
        </select>
        <select
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
          className="h-10 px-3.5 text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
        >
          <option value="">All Record Types</option>
          <option value="student">Student</option>
          <option value="enrollment">Enrolment</option>
          <option value="vehicle">Vehicle</option>
          <option value="instructor">Instructor</option>
        </select>
      </div>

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
          <div className="grid grid-cols-2 gap-3">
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
                <select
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
                </select>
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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Document Type *</label>
              <select
                value={uploadForm.document_type}
                onChange={(e) =>
                  setUploadForm((f) => ({ ...f, document_type: e.target.value }))
                }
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

      {/* E-Sign Modal */}
      <Modal
        open={esignOpen}
        onClose={() => setEsignOpen(false)}
        title="E-Sign Enrolment Agreement"
      >
        <form onSubmit={handleESign} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Enrolment *</label>
            <select
              required
              value={esignForm.enrollment_id}
              onChange={(e) =>
                setEsignForm((f) => ({ ...f, enrollment_id: e.target.value }))
              }
              className={inputCls}
            >
              {enrollments.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.enrollment_number} — {en.student_name || `Student #${en.student_id}`} ({en.course_name_snapshot})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Full Signer Name *</label>
            <input
              required
              value={esignForm.signer_name}
              onChange={(e) =>
                setEsignForm((f) => ({ ...f, signer_name: e.target.value }))
              }
              className={inputCls}
            />
          </div>
          <p className="text-xs text-[#8A8884] bg-[#FAF9F7] p-2.5 rounded-[4px] border border-[#EAE8E4]">
            By signing, the learner confirms FirstGear Driving School terms, 3-hour cancellation credit policy, and Pune RTO safety guidelines.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEsignOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Signing..." : "Confirm E-Signature"}
            </button>
          </div>
        </form>
      </Modal>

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
