import React, { useEffect, useState } from "react";
import { BookOpen, Plus } from "lucide-react";
import { ApiError } from "../api/client";
import {
  coursesApi,
  enrollmentsApi,
  financeApi,
  studentsApi,
} from "../api/services";
import type {
  Course,
  CreditBalance,
  CreditLedgerEntry,
  Enrollment,
  ExtraLessonPurchase,
  Student,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { formatDateTimeIST, formatINR, humanizeEnum } from "../utils/format";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Drawer, Modal } from "../components/ui/Modal";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";

export function CoursesPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState(isStaff ? "enrollments" : "catalogue");
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Enrolment Drawer
  const [selectedEnr, setSelectedEnr] = useState<Enrollment | null>(null);
  const [credits, setCredits] = useState<CreditBalance[]>([]);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [extraPurchases, setExtraPurchases] = useState<ExtraLessonPurchase[]>([]);
  const [extraQty, setExtraQty] = useState(1);
  const [overrideReason, setOverrideReason] = useState("");
  const [adjCompId, setAdjCompId] = useState<number | "">("");
  const [adjDelta, setAdjDelta] = useState(1);
  const [adjNotes, setAdjNotes] = useState("");
  const [drawerErr, setDrawerErr] = useState<string | null>(null);

  // New Enrolment Modal
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [newStudentId, setNewStudentId] = useState<number | "">("");
  const [newCourseId, setNewCourseId] = useState<number | "">("");
  const [newQty, setNewQty] = useState(1);
  const [modalErr, setModalErr] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [crs, enrs] = await Promise.all([
        coursesApi.list(false),
        enrollmentsApi.list({ page, page_size: 15 }),
      ]);
      setCourses(crs);
      setEnrollments(enrs.items);
      setTotal(enrs.total);
      if (isStaff) {
        const stus = await studentsApi.list({ page: 1, page_size: 100 });
        setStudents(stus.items);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load courses");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [page]);

  const openEnrolmentDrawer = async (enr: Enrollment) => {
    setSelectedEnr(enr);
    setDrawerErr(null);
    try {
      const [c, l, ex] = await Promise.all([
        enrollmentsApi.credits(enr.id),
        enrollmentsApi.creditLedger(enr.id),
        enrollmentsApi.listExtraLessons(enr.id),
      ]);
      setCredits(c);
      setLedger(l);
      setExtraPurchases(ex);
      if (c.length > 0) setAdjCompId(c[0].component_id);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Failed to load credits");
    }
  };

  const handleCreateEnrolment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentId || !newCourseId) return;
    setModalErr(null);
    try {
      const enr = await enrollmentsApi.create({
        student_id: Number(newStudentId),
        course_id: Number(newCourseId),
        quantity: newQty,
      });
      notify(`Created enrolment ${enr.enrollment_number}`);
      setEnrolOpen(false);
      loadAll();
      openEnrolmentDrawer(enr);
    } catch (err) {
      setModalErr(err instanceof ApiError ? err.detail : "Could not enrol");
    }
  };

  const handleGenerateInvoice = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const inv = await financeApi.createFromEnrollment(selectedEnr.id, {
        is_taxable: true,
      });
      notify(
        `Generated invoice ${inv.invoice_number} (${formatINR(inv.total_amount)}). Record payment in Accounting to activate.`
      );
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Invoice generation failed"
      );
    }
  };

  const handleActivate = async (withOverride: boolean) => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.activate(
        selectedEnr.id,
        withOverride
          ? { override_payment_check: true, override_reason: overrideReason }
          : {}
      );
      notify("Enrolment activated and initial credits granted");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Activation failed"
      );
    }
  };

  const handlePurchaseExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const purchase = await enrollmentsApi.purchaseExtraLessons(
        selectedEnr.id,
        extraQty
      );
      const inv = await financeApi.createFromExtraLesson(purchase.id, {
        is_taxable: true,
      });
      notify(
        `Extra lessons billed on ${inv.invoice_number}. Credits unlock once paid.`
      );
      await openEnrolmentDrawer(selectedEnr);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Extra lesson request failed"
      );
    }
  };

  const handleCreditAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnr || !adjCompId) return;
    setDrawerErr(null);
    try {
      await enrollmentsApi.adjustCredits(selectedEnr.id, {
        enrollment_component_id: Number(adjCompId),
        delta: adjDelta,
        reason: "manual_adjustment",
        notes: adjNotes.trim(),
      });
      notify("Credit ledger adjusted");
      setAdjNotes("");
      await openEnrolmentDrawer(selectedEnr);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Adjustment rejected");
    }
  };

  const handleComplete = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.complete(selectedEnr.id);
      notify("Enrolment marked completed");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Cannot complete");
    }
  };

  const handleCancelEnrolment = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.cancel(
        selectedEnr.id,
        "Cancelled via ERP"
      );
      notify("Enrolment cancelled");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Cannot cancel");
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Training", "Courses & Enrolments"]}
        title="Courses & Enrolments"
        subtitle="Manage FirstGear training packages, immutable enrolment snapshots, and auditable lesson credits"
        actions={
          isStaff && (
            <button
              type="button"
              onClick={() => {
                setModalErr(null);
                setEnrolOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              New Enrolment
            </button>
          )
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: "enrollments", label: "Enrolments & Credits", count: total },
          { id: "catalogue", label: "Course Catalogue", count: courses.length },
        ]}
      />

      <ErrorAlert message={error} />

      {tab === "enrollments" && (
        <DataTable
          rows={enrollments}
          keyField={(e) => e.id}
          loading={loading}
          page={page}
          pageSize={15}
          total={total}
          onPageChange={setPage}
          onRowClick={openEnrolmentDrawer}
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
              key: "student",
              header: "Learner",
              render: (e) => e.student_name || `Student #${e.student_id}`,
            },
            {
              key: "course",
              header: "Package Snapshot",
              render: (e) => (
                <div>
                  <div className="font-medium text-[#171717]">
                    {e.course_name_snapshot}
                  </div>
                  <div className="text-[12.5px] text-[#73706B]">
                    Qty {e.quantity} • Unit {formatINR(e.unit_price_snapshot)}
                  </div>
                </div>
              ),
            },
            {
              key: "total",
              header: "Total Fee",
              render: (e) => (
                <span className="font-medium tabular-nums">
                  {formatINR(e.total_price)}
                </span>
              ),
            },
            {
              key: "created",
              header: "Created",
              render: (e) => formatDateTimeIST(e.created_at),
            },
            {
              key: "status",
              header: "Status",
              render: (e) => <StatusBadge status={e.status} />,
            },
          ]}
        />
      )}

      {tab === "catalogue" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((course) => (
            <div
              key={course.id}
              className="group rounded-lg border border-[#EAE8E4] p-5 bg-white hover:border-[#C5C0B8] hover:shadow-xs hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11.5px] font-mono tracking-[0.04em] uppercase text-[#8A8884]">
                      {course.code}
                    </div>
                    <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[#171717] mt-1 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#B5503A] group-hover:scale-110 transition-transform duration-200" />
                      {course.name}
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="text-[22px] font-semibold tracking-[-0.025em] leading-tight text-[#171717] tabular-nums">
                      {formatINR(course.price)}
                    </div>
                    <div className="text-[12px] text-[#8A8884] mt-0.5">
                      {humanizeEnum(course.pricing_model)}
                    </div>
                  </div>
                </div>
                {course.description && (
                  <p className="text-[13px] text-[#6E6C68] mt-2.5 leading-relaxed">
                    {course.description}
                  </p>
                )}

                <div className="mt-4 border-t border-[#F0EDE8] pt-3 space-y-2">
                  {course.components.map((comp) => (
                    <div
                      key={comp.id}
                      className="flex items-center justify-between text-[13px] text-[#57544F]"
                    >
                      <span>{comp.label}</span>
                      <span className="text-[#8A8884] tabular-nums">
                        ×{comp.quantity}
                        {comp.duration_minutes
                          ? ` (${comp.duration_minutes}m)`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-[#F0EDE8] flex justify-between items-center">
                <StatusBadge
                  status={course.is_active ? "active" : "inactive"}
                />
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewCourseId(course.id);
                      setEnrolOpen(true);
                    }}
                    className={btnSecondary}
                  >
                    Enrol Learner
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* New Enrolment Modal */}
      <Modal
        open={enrolOpen}
        onClose={() => setEnrolOpen(false)}
        title="Create Course Enrolment"
        subtitle="Snapshots current course price & included components"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleCreateEnrolment} className="space-y-3.5">
          <div>
            <label className={labelCls}>Student *</label>
            <select
              required
              value={newStudentId}
              onChange={(e) => setNewStudentId(Number(e.target.value))}
              className={inputCls}
            >
              <option value="">Select learner...</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.phone})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Course *</label>
            <select
              required
              value={newCourseId}
              onChange={(e) => setNewCourseId(Number(e.target.value))}
              className={inputCls}
            >
              <option value="">Select course...</option>
              {courses
                .filter((c) => c.is_active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {formatINR(c.price)}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Quantity</label>
            <input
              type="number"
              min={1}
              max={100}
              value={newQty}
              onChange={(e) => setNewQty(Number(e.target.value))}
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

      {/* Enrolment Credit & Lifecycle Drawer */}
      <Drawer
        open={Boolean(selectedEnr)}
        onClose={() => setSelectedEnr(null)}
        title={selectedEnr?.enrollment_number || "Enrolment"}
        subtitle={
          selectedEnr
            ? `${selectedEnr.student_name || `Student #${selectedEnr.student_id}`} • ${selectedEnr.course_name_snapshot}`
            : ""
        }
      >
        {selectedEnr && (
          <div className="space-y-5">
            <ErrorAlert message={drawerErr} />

            <div className="border border-[#EAE8E4] rounded-md p-3.5 bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="text-[#8A8884]">Status: </span>
                <StatusBadge status={selectedEnr.status} />
                <span className="ml-3 font-medium tabular-nums">
                  {formatINR(selectedEnr.total_price)}
                </span>
              </div>
              {isStaff && selectedEnr.status === "pending_payment" && (
                <button
                  type="button"
                  onClick={handleGenerateInvoice}
                  className={btnPrimary}
                >
                  Generate GST Invoice
                </button>
              )}
              {isStaff && selectedEnr.status === "active" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleComplete}
                    className={btnSecondary}
                  >
                    Mark Completed
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelEnrolment}
                    className={btnDanger}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {isAdmin && selectedEnr.status === "pending_payment" && (
              <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[#171717]">
                  Activation Controls (Payment-Gated by Default)
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleActivate(false)}
                    className={btnSecondary}
                  >
                    Activate (Verify ≥50% Paid)
                  </button>
                </div>
                <div className="border-t border-[#F0EDE8] pt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Admin override reason (e.g. corporate billing)..."
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!overrideReason.trim()}
                    onClick={() => handleActivate(true)}
                    className={btnSecondary}
                  >
                    Admin Override
                  </button>
                </div>
              </div>
            )}

            {/* Credit Balances */}
            <div>
              <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#171717] mb-2">
                Included Service Credits
              </h4>
              <DataTable
                rows={credits}
                keyField={(c) => c.component_id}
                columns={[
                  {
                    key: "label",
                    header: "Component",
                    render: (c) => (
                      <div>
                        <div className="font-medium text-[#171717]">
                          {c.label}
                        </div>
                        <div className="text-[12px] text-[#73706B]">
                          {c.duration_minutes ? `${c.duration_minutes}m` : ""}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "granted",
                    header: "Granted",
                    render: (c) => c.total_granted,
                  },
                  {
                    key: "used",
                    header: "Used",
                    render: (c) => c.total_used,
                  },
                  {
                    key: "res",
                    header: "Reserved",
                    render: (c) => c.reserved_for_upcoming,
                  },
                  {
                    key: "avail",
                    header: "Bookable",
                    render: (c) => (
                      <span className="font-semibold text-[#171717] tabular-nums">
                        {c.available_to_book}
                      </span>
                    ),
                  },
                ]}
              />
            </div>

            {/* Extra Lesson Purchase */}
            {isStaff && selectedEnr.status === "active" && (
              <form
                onSubmit={handlePurchaseExtra}
                className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Purchase Extra Lessons (₹450/lesson + GST)
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={extraQty}
                    onChange={(e) => setExtraQty(Number(e.target.value))}
                    className="h-9 w-24 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-xs text-[#171717]"
                  />
                  <button type="submit" className={btnPrimary}>
                    Create Purchase & Invoice
                  </button>
                </div>
                {extraPurchases.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {extraPurchases.map((ex) => (
                      <div
                        key={ex.id}
                        className="flex justify-between text-xs text-[#8A8884]"
                      >
                        <span>
                          Purchase #{ex.id}: {ex.quantity} lessons (
                          {formatINR(ex.total_price)})
                        </span>
                        <StatusBadge status={ex.status} />
                      </div>
                    ))}
                  </div>
                )}
              </form>
            )}

            {/* Admin Credit Adjustment */}
            {isAdmin && (
              <form
                onSubmit={handleCreditAdjust}
                className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Manual Credit Adjustment (Audited)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={adjCompId}
                    onChange={(e) => setAdjCompId(Number(e.target.value))}
                    className={inputCls}
                  >
                    {credits.map((c) => (
                      <option key={c.component_id} value={c.component_id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={adjDelta}
                    onChange={(e) => setAdjDelta(Number(e.target.value))}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    required
                    value={adjNotes}
                    onChange={(e) => setAdjNotes(e.target.value)}
                    placeholder="Reason..."
                    className={inputCls}
                  />
                </div>
                <button type="submit" className={btnSecondary}>
                  Apply Credit Adjustment
                </button>
              </form>
            )}

            {/* Ledger Audit Trail */}
            <div>
              <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#171717] mb-2">
                Credit Ledger History
              </h4>
              <div className="space-y-1.5">
                {ledger.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between text-[13px] border border-[#F0EDE8] rounded px-3 py-2"
                  >
                    <div>
                      <span className="font-medium text-[#171717]">
                        {humanizeEnum(item.reason)}
                      </span>
                      {item.notes && (
                        <span className="text-[#8A8884]"> — {item.notes}</span>
                      )}
                      <div className="text-[12px] text-[#73706B]">
                        {formatDateTimeIST(item.created_at)}
                      </div>
                    </div>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.delta > 0 ? "text-[#2F6B45]" : "text-[#B5503A]"
                      }`}
                    >
                      {item.delta > 0 ? `+${item.delta}` : item.delta}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
