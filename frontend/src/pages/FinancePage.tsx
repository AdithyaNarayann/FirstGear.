import { useEffect, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  Receipt,
  RefreshCcw,
} from "lucide-react";
import {
  enrollmentsApi,
  financeApi,
  instructorsApi,
  payrollApi,
  studentsApi,
} from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { KpiStrip } from "../components/ui/KpiStrip";
import { DataTable, type Column } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Drawer, Modal } from "../components/ui/Modal";
import { PrintDocumentModal } from "../components/common/PrintDocumentModal";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
  SelectBox,
} from "../components/ui/FormControls";
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  humanizeEnum,
  todayLocalISO,
} from "../utils/format";
import type {
  Enrollment,
  Instructor,
  Invoice,
  PayrollRecord,
  Student,
} from "../types/api";

interface ReceiptView {
  receipt_number: string;
  paid_at: string;
  amount_paid: string;
  payment_method: string;
  reference_number: string | null;
  invoice: Invoice;
}

export function FinancePage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isAdmin = user?.role === "admin";
  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isInstructor = user?.role === "instructor";

  const [tab, setTab] = useState(isInstructor ? "payroll" : "invoices");

  // Invoices State
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [totalInvoices, setTotalInvoices] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reference options for staff
  const [students, setStudents] = useState<Student[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);

  // Selected Invoice Drawer & Printable View
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [printDoc, setPrintDoc] = useState<{
    open: boolean;
    mode: "invoice" | "receipt";
    invoice: Invoice | null;
    receipt?: ReceiptView | null;
  }>({ open: false, mode: "invoice", invoice: null, receipt: null });

  // Generate Invoice Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"enrollment" | "manual">("enrollment");
  const [enrInvForm, setEnrInvForm] = useState({
    enrollment_id: "",
    is_taxable: true,
    tax_rate_percent: "18",
    govt_rto_fee_amount: "0.00",
    govt_rto_fee_description: "Government RTO Licence & Test Fee",
    due_date: todayLocalISO(),
    notes: "",
  });
  const [manualInvForm, setManualInvForm] = useState({
    student_id: "",
    category: "other_service",
    description: "",
    quantity: 1,
    unit_price: "",
    is_govt_fee: false,
    is_taxable: true,
    tax_rate_percent: "18",
    due_date: todayLocalISO(),
    notes: "",
  });

  // Record Payment Modal
  const [payOpen, setPayOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    amount: "",
    payment_method: "upi",
    reference_number: "",
    idempotency_key: "",
    notes: "",
  });

  // Receipt Modal
  const [receiptData, setReceiptData] = useState<ReceiptView | null>(null);

  // Refund Modal (Admin)
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundForm, setRefundForm] = useState({
    amount: "",
    refund_method: "upi",
    reason: "",
    idempotency_key: "",
  });

  // Reconciliation State (Admin)
  const [reconciliation, setReconciliation] = useState<{
    total_invoiced: string;
    total_tax_billed: string;
    total_govt_fees_billed: string;
    total_payments_collected: string;
    total_refunds: string;
    net_collected: string;
    outstanding_receivables: string;
    ledger_balances_match: boolean;
    by_payment_method: { payment_method: string; count: number; amount: string }[];
  } | null>(null);

  // Payroll State (Admin + Instructor)
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [genPayrollOpen, setGenPayrollOpen] = useState(false);
  const [genPayrollForm, setGenPayrollForm] = useState({
    instructor_id: "",
    period_start: todayLocalISO().slice(0, 8) + "01",
    period_end: todayLocalISO(),
    adjustments_amount: "0.00",
    adjustment_notes: "",
  });
  const [adjustTarget, setAdjustTarget] = useState<PayrollRecord | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    adjustments_amount: "0.00",
    adjustment_notes: "",
  });
  const [payPayrollTarget, setPayPayrollTarget] = useState<PayrollRecord | null>(null);
  const [payrollRef, setPayrollRef] = useState("");
  const [selectedPayroll, setSelectedPayroll] = useState<PayrollRecord | null>(null);

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadInvoices = async (p = page) => {
    if (isInstructor) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await financeApi.listInvoices({
        invoice_status: statusFilter || undefined,
        page: p,
        page_size: pageSize,
      });
      setInvoices(res.items);
      setTotalInvoices(res.total);
      if (selectedInvoice) {
        const refreshed = res.items.find((i) => i.id === selectedInvoice.id);
        if (refreshed) setSelectedInvoice(refreshed);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load invoices");
    } finally {
      setLoading(false);
    }
  };

  const loadPayrolls = async () => {
    if (!isAdmin && !isInstructor) return;
    setPayrollLoading(true);
    try {
      const res = await payrollApi.list();
      setPayrolls(res);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to load payroll", "error");
    } finally {
      setPayrollLoading(false);
    }
  };

  const loadReconciliation = async () => {
    if (!isAdmin) return;
    try {
      const res = await financeApi.reconciliation();
      setReconciliation(res);
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Failed to load reconciliation",
        "error"
      );
    }
  };

  useEffect(() => {
    if (!isInstructor) {
      void loadInvoices(page);
    } else {
      setLoading(false);
    }
  }, [page, statusFilter, isInstructor]);

  useEffect(() => {
    if (tab === "payroll") void loadPayrolls();
    if (tab === "reconciliation" && isAdmin) void loadReconciliation();
  }, [tab, isAdmin]);

  useEffect(() => {
    if (!isStaff) return;
    Promise.all([
      studentsApi.list({ page_size: 100 }),
      enrollmentsApi.list({ page_size: 100 }),
      isAdmin
        ? instructorsApi.list({ page_size: 100 })
        : Promise.resolve({ items: [] as Instructor[] }),
    ])
      .then(([st, en, inst]) => {
        setStudents(st.items);
        setEnrollments(en.items);
        setInstructors(inst.items);
        if (st.items.length > 0) {
          setManualInvForm((f) => ({ ...f, student_id: String(st.items[0].id) }));
        }
        if (en.items.length > 0) {
          setEnrInvForm((f) => ({ ...f, enrollment_id: String(en.items[0].id) }));
        }
        if (inst.items.length > 0) {
          setGenPayrollForm((f) => ({
            ...f,
            instructor_id: String(inst.items[0].id),
          }));
        }
      })
      .catch(() => {});
  }, [isStaff, isAdmin]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    try {
      let created: Invoice;
      if (createMode === "enrollment") {
        created = await financeApi.createFromEnrollment(
          Number(enrInvForm.enrollment_id),
          {
            is_taxable: enrInvForm.is_taxable,
            tax_rate_percent: enrInvForm.is_taxable
              ? enrInvForm.tax_rate_percent
              : "0",
            govt_rto_fee_amount: enrInvForm.govt_rto_fee_amount || "0",
            govt_rto_fee_description: enrInvForm.govt_rto_fee_description,
            due_date: enrInvForm.due_date || null,
            notes: enrInvForm.notes || null,
          }
        );
      } else {
        created = await financeApi.createManualInvoice({
          student_id: Number(manualInvForm.student_id),
          due_date: manualInvForm.due_date || null,
          notes: manualInvForm.notes || null,
          line_items: [
            {
              category: manualInvForm.category,
              description: manualInvForm.description,
              quantity: manualInvForm.quantity,
              unit_price: manualInvForm.unit_price,
              is_govt_fee:
                manualInvForm.is_govt_fee ||
                manualInvForm.category === "govt_rto_fee",
              is_taxable:
                manualInvForm.category === "govt_rto_fee"
                  ? false
                  : manualInvForm.is_taxable,
              tax_rate_percent: manualInvForm.is_taxable
                ? manualInvForm.tax_rate_percent
                : "0",
            },
          ],
        });
      }
      notify(`Invoice ${created.invoice_number} created`, "success");
      setCreateOpen(false);
      await loadInvoices(1);
      setSelectedInvoice(created);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to create invoice"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    setSaving(true);
    setModalError(null);
    try {
      await financeApi.recordPayment(selectedInvoice.id, {
        amount: payForm.amount,
        payment_method: payForm.payment_method,
        reference_number: payForm.reference_number || null,
        idempotency_key: payForm.idempotency_key || undefined,
        notes: payForm.notes || null,
      });
      notify("Payment recorded and invoice updated", "success");
      setPayOpen(false);
      await loadInvoices(page);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to record payment"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    setSaving(true);
    setModalError(null);
    try {
      await financeApi.refund(selectedInvoice.id, {
        amount: refundForm.amount,
        refund_method: refundForm.refund_method,
        reason: refundForm.reason,
        idempotency_key: refundForm.idempotency_key || undefined,
      });
      notify("Refund processed", "success");
      setRefundOpen(false);
      await loadInvoices(page);
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "Refund failed");
    } finally {
      setSaving(false);
    }
  };

  const handleOpenReceipt = async (paymentId: number) => {
    try {
      const rec = await financeApi.receipt(paymentId);
      setReceiptData(rec);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Receipt unavailable", "error");
    }
  };

  const handleGeneratePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    try {
      await payrollApi.generate({
        instructor_id: Number(genPayrollForm.instructor_id),
        period_start: genPayrollForm.period_start,
        period_end: genPayrollForm.period_end,
        adjustments_amount: genPayrollForm.adjustments_amount || "0",
        adjustment_notes: genPayrollForm.adjustment_notes || null,
      });
      notify("Payroll statement generated from completed lessons", "success");
      setGenPayrollOpen(false);
      await loadPayrolls();
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Payroll generation failed"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setSaving(true);
    setModalError(null);
    try {
      await payrollApi.adjust(adjustTarget.id, adjustForm);
      notify("Payroll adjustment saved", "success");
      setAdjustTarget(null);
      await loadPayrolls();
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Adjustment update failed"
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePayPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPayrollTarget) return;
    setSaving(true);
    setModalError(null);
    try {
      await payrollApi.pay(payPayrollTarget.id, payrollRef);
      notify("Payroll marked paid", "success");
      setPayPayrollTarget(null);
      setPayrollRef("");
      await loadPayrolls();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.detail : "Mark paid failed");
    } finally {
      setSaving(false);
    }
  };

  const totalBilledVisible = invoices.reduce(
    (s, i) => s + Number(i.total_amount),
    0
  );
  const totalPaidVisible = invoices.reduce(
    (s, i) => s + Number(i.paid_amount),
    0
  );
  const totalOutstandingVisible = invoices.reduce(
    (s, i) => s + Number(i.outstanding_balance),
    0
  );

  const invoiceCols: Column<Invoice>[] = [
    {
      key: "num",
      header: "Invoice #",
      render: (i) => (
        <div>
          <div className="font-mono font-medium text-[#171717]">
            {i.invoice_number}
          </div>
          <div className="text-xs text-[#8A8884]">
            {formatDateIST(i.issued_at)}
          </div>
        </div>
      ),
    },
    {
      key: "student",
      header: "Learner",
      render: (i) => (
        <span className="font-medium text-[#171717]">
          {i.student_name || `Student #${i.student_id}`}
        </span>
      ),
    },
    {
      key: "breakdown",
      header: "School / GST / Govt Fee",
      render: (i) => (
        <div className="text-xs tabular-nums text-[#57544F]">
          Fee {formatINR(i.subtotal_amount)} · GST {formatINR(i.tax_amount)}
          {Number(i.govt_fee_amount) > 0 &&
            ` · Govt ${formatINR(i.govt_fee_amount)}`}
        </div>
      ),
    },
    {
      key: "total",
      header: "Total",
      render: (i) => (
        <span className="tabular-nums font-semibold text-[#171717]">
          {formatINR(i.total_amount)}
        </span>
      ),
    },
    {
      key: "outstanding",
      header: "Outstanding",
      render: (i) => (
        <span
          className={`tabular-nums font-medium ${
            Number(i.outstanding_balance) > 0
              ? "text-[#B45309]"
              : "text-[#157347]"
          }`}
        >
          {formatINR(i.outstanding_balance)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (i) => <StatusBadge status={i.status} />,
    },
  ];

  const payrollCols: Column<PayrollRecord>[] = [
    {
      key: "num",
      header: "Payroll #",
      render: (p) => (
        <div>
          <div className="font-mono font-medium text-[#171717]">
            {p.payroll_number}
          </div>
          <div className="text-xs text-[#8A8884]">
            {formatDateIST(p.period_start)} – {formatDateIST(p.period_end)}
          </div>
        </div>
      ),
    },
    {
      key: "instructor",
      header: "Instructor",
      render: (p) => (
        <span className="font-medium text-[#171717]">
          {instructors.find((i) => i.id === p.instructor_id)?.full_name ||
            `Instructor #${p.instructor_id}`}
        </span>
      ),
    },
    {
      key: "hours",
      header: "Completed Teaching",
      render: (p) => (
        <span className="text-xs tabular-nums">
          {p.completed_lessons_count} lessons · {p.total_teaching_hours} hrs (
          {humanizeEnum(p.compensation_model_snapshot)} @{" "}
          {formatINR(p.rate_snapshot)})
        </span>
      ),
    },
    {
      key: "net",
      header: "Net Payable",
      render: (p) => (
        <div className="tabular-nums">
          <div className="font-semibold text-[#171717]">
            {formatINR(p.net_amount)}
          </div>
          {Number(p.adjustments_amount) !== 0 && (
            <div className="text-[11px] text-[#8A8884]">
              Adj: {formatINR(p.adjustments_amount)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <StatusBadge status={p.status} />,
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (p) => (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setSelectedPayroll(p)}
            className="fg-press text-xs font-medium text-[#D94E34] hover:underline cursor-pointer"
          >
            Statement
          </button>
          {isAdmin && p.status === "draft" && (
            <>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setAdjustTarget(p);
                  setAdjustForm({
                    adjustments_amount: p.adjustments_amount,
                    adjustment_notes: p.adjustment_notes || "",
                  });
                }}
                className="fg-press text-xs text-[#57544F] hover:underline cursor-pointer"
              >
                Adjust
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setPayPayrollTarget(p);
                }}
                className="fg-press text-xs font-medium text-[#157347] hover:underline cursor-pointer"
              >
                Mark Paid
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  const availableTabs = [
    ...(!isInstructor ? [{ id: "invoices", label: "Invoices & Payments", count: totalInvoices || undefined }] : []),
    ...(isAdmin ? [{ id: "reconciliation", label: "GST & Reconciliation" }] : []),
    ...(isAdmin || isInstructor ? [{ id: "payroll", label: "Instructor Payroll", count: payrolls.length || undefined }] : []),
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Accounting", "Finance & Payroll"]}
        title={isInstructor ? "My Instructor Payroll" : "Invoices, Payments & GST"}
        subtitle={
          isInstructor
            ? "Compensation computed directly from completed lesson duration and rate snapshots."
            : "Manages course billing, separate government RTO fee tracking, configurable GST, idempotent partial payments, refunds, and payroll."
        }
        actions={
          !isInstructor && (
            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  void financeApi
                    .exportInvoicesCsv({
                      invoice_status: statusFilter || undefined,
                    })
                    .catch((err) =>
                      notify(
                        err instanceof ApiError ? err.detail : "CSV export failed",
                        "error"
                      )
                    );
                }}
                className={btnSecondary + " w-full sm:w-auto"}
              >
                <Download className="w-4 h-4" /> Export CSV
              </button>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setModalError(null);
                    setCreateOpen(true);
                  }}
                  className={btnPrimary + " w-full sm:w-auto"}
                >
                  <Plus className="w-4 h-4" /> New Invoice
                </button>
              )}
            </div>
          )
        }
      />

      {availableTabs.length > 1 && (
        <Tabs
          tabs={availableTabs.map((t) => ({
            ...t,
            mobileLabel:
              t.id === "invoices"
                ? "Invoices"
                : t.id === "reconciliation"
                ? "GST & Recon"
                : "Payroll",
          }))}
          activeTab={tab}
          onChange={setTab}
        />
      )}

      {tab === "invoices" && !isInstructor && (
        <div className="fg-animate-fade">
          <KpiStrip
            items={[
              {
                label: "Invoices Shown",
                value: totalInvoices,
                icon: <FileSpreadsheet className="w-4 h-4" />,
              },
              {
                label: "Billed (Page)",
                value: formatINR(totalBilledVisible),
                icon: <Receipt className="w-4 h-4" />,
              },
              {
                label: "Collected (Page)",
                value: formatINR(totalPaidVisible),
                icon: <Banknote className="w-4 h-4" />,
              },
              {
                label: "Outstanding Balance (Page)",
                value: formatINR(totalOutstandingVisible),
                icon: <CheckCircle2 className="w-4 h-4" />,
              },
            ]}
          />

          <div className="my-4 flex items-center gap-2">
            <SelectBox
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[200px] px-3.5 text-[15px] md:text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
            >
              <option value="">All Invoice Statuses</option>
              <option value="issued">Issued</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="refunded">Refunded</option>
            </SelectBox>
          </div>

          {error && (
            <div className="mb-4">
              <ErrorAlert message={error} />
            </div>
          )}

          <DataTable
            columns={invoiceCols}
            rows={invoices}
            keyField={(i) => i.id}
            loading={loading}
            page={page}
            pageSize={pageSize}
            total={totalInvoices}
            onPageChange={setPage}
            onRowClick={(i) => setSelectedInvoice(i)}
            emptyTitle="No invoices recorded"
            emptySubtitle="Create an invoice from a student enrolment to track partial or full payments."
            mobileRender={(i) => (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[14.5px] text-[#171717] truncate">
                      {i.student_name || `Student #${i.student_id}`}
                    </div>
                    <div className="text-[12px] text-[#73706B] font-mono">
                      {i.invoice_number} · {formatDateIST(i.issued_at)}
                    </div>
                  </div>
                  <StatusBadge status={i.status} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12.5px] tabular-nums">
                  <span className="text-[#6E6C68]">
                    Total: <strong className="text-[#171717]">{formatINR(i.total_amount)}</strong>
                  </span>
                  <span
                    className={
                      Number(i.outstanding_balance) > 0
                        ? "font-semibold text-[#B45309]"
                        : "font-medium text-[#157347]"
                    }
                  >
                    Due: {formatINR(i.outstanding_balance)}
                  </span>
                </div>
              </div>
            )}
          />
        </div>
      )}

      {tab === "reconciliation" && isAdmin && reconciliation && (
        <div className="space-y-5 md:space-y-6 fg-animate-fade">
          <KpiStrip
            items={[
              {
                label: "Total Invoiced",
                value: formatINR(reconciliation.total_invoiced),
                icon: <FileSpreadsheet className="w-4 h-4" />,
              },
              {
                label: "GST Billed (Taxable Services)",
                value: formatINR(reconciliation.total_tax_billed),
                icon: <Receipt className="w-4 h-4" />,
              },
              {
                label: "Non-Taxable Govt RTO Fees",
                value: formatINR(reconciliation.total_govt_fees_billed),
                icon: <FileSpreadsheet className="w-4 h-4" />,
              },
              {
                label: "Net Collected",
                value: formatINR(reconciliation.net_collected),
                icon: <Banknote className="w-4 h-4" />,
              },
              {
                label: "Outstanding Receivables",
                value: formatINR(reconciliation.outstanding_receivables),
                icon: <CheckCircle2 className="w-4 h-4" />,
              },
            ]}
          />

          <div className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2 text-sm flex-1 min-w-[200px]">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
                  reconciliation.ledger_balances_match
                    ? "text-[#157347]"
                    : "text-[#C23B2B]"
                }`}
              />
              <span className="font-medium text-[#171717]">
                Invoice Ledger Integrity Check:{" "}
                {reconciliation.ledger_balances_match
                  ? "All payment & refund ledgers reconcile cleanly."
                  : "Balance discrepancy detected."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadReconciliation()}
              className={btnSecondary + " shrink-0 !px-3.5"}
            >
              <RefreshCcw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          <div className="border border-[#EAE8E4] rounded-[6px] p-4 md:p-5 bg-white">
            <h3 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3.5">
              Collections by Payment Method
            </h3>
            {reconciliation.by_payment_method.length === 0 ? (
              <div className="text-sm text-[#8A8884]">No payments recorded yet.</div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-3">
                {reconciliation.by_payment_method.map((m) => (
                  <div
                    key={m.payment_method}
                    className="border border-[#EAE8E4] hover:border-[#C5C0B8] hover:bg-white hover:shadow-2xs rounded-[6px] p-3.5 bg-[#FAF9F7] transition-all duration-150"
                  >
                    <div className="text-[11px] font-semibold tracking-[0.07em] text-[#7A7772] uppercase">
                      {humanizeEnum(m.payment_method)}
                    </div>
                    <div className="text-[20px] font-semibold tracking-[-0.02em] text-[#171717] tabular-nums mt-1.5">
                      {formatINR(m.amount)}
                    </div>
                    <div className="text-[12px] text-[#73706B] mt-0.5">
                      {m.count} transaction(s)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "payroll" && (isAdmin || isInstructor) && (
        <div className="space-y-3 fg-animate-fade">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setGenPayrollOpen(true);
                }}
                className={btnPrimary + " w-full sm:w-auto"}
              >
                <Plus className="w-4 h-4" /> Generate Payroll
              </button>
            </div>
          )}
          <DataTable
            columns={payrollCols}
            rows={payrolls}
            keyField={(p) => p.id}
            loading={payrollLoading}
            emptyTitle="No payroll statements generated"
            emptySubtitle="Administrators can generate instructor payroll runs for a completed lesson date range."
            mobileRender={(p) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {instructors.find((i) => i.id === p.instructor_id)?.full_name ||
                        `Instructor #${p.instructor_id}`}
                    </div>
                    <div className="text-[12px] text-[#73706B] font-mono">
                      {p.payroll_number} · {formatDateIST(p.period_start)} –{" "}
                      {formatDateIST(p.period_end)}
                    </div>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
                <div className="flex items-center justify-between gap-2 text-[12.5px] pt-1.5 border-t border-[#F0EDE8]">
                  <span className="text-[#6E6C68] tabular-nums">
                    {p.completed_lessons_count} lessons · {p.total_teaching_hours} hrs
                  </span>
                  <span className="font-semibold text-[#171717] tabular-nums">
                    {formatINR(p.net_amount)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedPayroll(p)}
                    className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                  >
                    Statement
                  </button>
                  {isAdmin && p.status === "draft" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setAdjustTarget(p);
                          setAdjustForm({
                            adjustments_amount: p.adjustments_amount,
                            adjustment_notes: p.adjustment_notes || "",
                          });
                        }}
                        className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                      >
                        Adjust
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setModalError(null);
                          setPayPayrollTarget(p);
                        }}
                        className={btnPrimary + " !h-8 !px-2.5 !text-[12px]"}
                      >
                        Mark Paid
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          />
        </div>
      )}

      {/* Invoice Detail Drawer */}
      <Drawer
        open={!!selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? selectedInvoice.invoice_number : ""}
        subtitle={
          selectedInvoice
            ? `${selectedInvoice.student_name || `Student #${selectedInvoice.student_id}`} · Issued ${formatDateIST(selectedInvoice.issued_at)}`
            : ""
        }
        widthClass="max-w-xl"
      >
        {selectedInvoice && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border border-[#EAE8E4] rounded-[6px] p-4 bg-[#FAF9F7]">
              <div>
                <div className="text-xs text-[#8A8884]">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selectedInvoice.status} />
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                  Outstanding Balance
                </div>
                <div className="text-[24px] font-semibold tracking-[-0.03em] text-[#171717] mt-0.5">
                  {formatINR(selectedInvoice.outstanding_balance)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setPrintDoc({
                    open: true,
                    mode: "invoice",
                    invoice: selectedInvoice,
                    receipt: null,
                  })
                }
                className={btnSecondary}
              >
                <Printer className="w-4 h-4" /> Print Invoice / PDF
              </button>
              {isStaff && Number(selectedInvoice.outstanding_balance) > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setModalError(null);
                    setPayForm({
                      amount: selectedInvoice.outstanding_balance,
                      payment_method: "upi",
                      reference_number: "",
                      idempotency_key: `pay-${selectedInvoice.id}-${Date.now()}`,
                      notes: "",
                    });
                    setPayOpen(true);
                  }}
                  className={btnPrimary}
                >
                  <Banknote className="w-4 h-4" /> Record Payment
                </button>
              )}
              {isAdmin &&
                Number(selectedInvoice.paid_amount) >
                  Number(selectedInvoice.refunded_amount) && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null);
                      setRefundForm({
                        amount: "",
                        refund_method: "upi",
                        reason: "",
                        idempotency_key: `ref-${selectedInvoice.id}-${Date.now()}`,
                      });
                      setRefundOpen(true);
                    }}
                    className={btnDanger}
                  >
                    Issue Refund
                  </button>
                )}
            </div>

            {/* Line items */}
            <div className="border border-[#EAE8E4] rounded-[6px] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#EAE8E4] text-xs font-semibold text-[#57544F]">
                Invoice Line Items (School Fees vs Govt RTO Fees)
              </div>
              <div className="divide-y divide-[#F3F4F6]">
                {selectedInvoice.line_items.map((li) => (
                  <div
                    key={li.id}
                    className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-medium text-[#171717]">
                        {li.description}
                      </div>
                      <div className="text-[#8A8884] mt-0.5">
                        {humanizeEnum(li.category)} · Qty {li.quantity} ×{" "}
                        {formatINR(li.unit_price)}{" "}
                        {li.is_govt_fee
                          ? "· Govt Fee (0% Tax)"
                          : li.is_taxable
                          ? `· GST ${li.tax_rate_percent}%`
                          : "· Non-Taxable"}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-medium text-[#171717]">
                        {formatINR(li.line_total)}
                      </div>
                      {Number(li.line_tax) > 0 && (
                        <div className="text-[#8A8884]">
                          incl. tax {formatINR(li.line_tax)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="px-4 py-3 bg-[#FAF9F7] border-t border-[#EAE8E4] space-y-1 text-xs tabular-nums">
                <div className="flex justify-between text-[#57544F]">
                  <span>School Service Fees</span>
                  <span>{formatINR(selectedInvoice.subtotal_amount)}</span>
                </div>
                <div className="flex justify-between text-[#57544F]">
                  <span>GST Tax</span>
                  <span>{formatINR(selectedInvoice.tax_amount)}</span>
                </div>
                <div className="flex justify-between text-[#57544F]">
                  <span>Government RTO Fees (Exempt)</span>
                  <span>{formatINR(selectedInvoice.govt_fee_amount)}</span>
                </div>
                <div className="flex justify-between font-semibold text-sm text-[#171717] pt-1 border-t border-[#EAE8E4]">
                  <span>Invoice Total</span>
                  <span>{formatINR(selectedInvoice.total_amount)}</span>
                </div>
                <div className="flex justify-between text-[#2F6B45]">
                  <span>Total Paid</span>
                  <span>{formatINR(selectedInvoice.paid_amount)}</span>
                </div>
                {Number(selectedInvoice.refunded_amount) > 0 && (
                  <div className="flex justify-between text-[#B5503A]">
                    <span>Refunded</span>
                    <span>-{formatINR(selectedInvoice.refunded_amount)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Payments history */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#8A8884] mb-2">
                Payment Transactions
              </h3>
              {selectedInvoice.payments.length === 0 ? (
                <div className="text-xs text-[#8A8884] border border-[#EAE8E4] rounded-[4px] p-3">
                  No payments recorded yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedInvoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="border border-[#EAE8E4] rounded-[4px] p-3 text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#171717]">
                          {p.receipt_number}
                        </div>
                        <div className="text-[#8A8884]">
                          {humanizeEnum(p.payment_method)} ·{" "}
                          {formatDateTimeIST(p.paid_at)}
                          {p.reference_number && ` · Ref ${p.reference_number}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold tabular-nums text-[#2F6B45]">
                          {formatINR(p.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOpenReceipt(p.id)}
                          className="text-[#B5503A] hover:underline inline-flex items-center gap-1"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Receipt
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Refunds history */}
            {selectedInvoice.refunds.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#8A8884] mb-2">
                  Refunds Issued
                </h3>
                <div className="space-y-2">
                  {selectedInvoice.refunds.map((rf) => (
                    <div
                      key={rf.id}
                      className="border border-[#DFD2CE] bg-[#FAF9F7] rounded-[6px] p-3.5 text-[13px] flex justify-between"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#171717]">
                          {rf.refund_number}
                        </div>
                        <div className="text-[#57544F]">
                          {rf.reason} · {formatDateTimeIST(rf.refunded_at)}
                        </div>
                      </div>
                      <span className="font-semibold tabular-nums text-[#9E3F2B]">
                        -{formatINR(rf.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Create Invoice Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Generate GST Invoice"
        subtitle="Create an immutable invoice snapshot from an enrolment or manual service item."
      >
        <form onSubmit={handleCreateInvoice} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div className="flex gap-2 border-b border-[#EAE8E4] pb-2.5">
            <button
              type="button"
              onClick={() => setCreateMode("enrollment")}
              className={`fg-btn min-h-[40px] md:min-h-0 px-3.5 py-1.5 text-[13px] font-medium rounded-[5px] cursor-pointer ${
                createMode === "enrollment"
                  ? "bg-[#18181B] text-white"
                  : "text-[#6E6C68] hover:text-[#171717] hover:bg-[#FAF9F7]"
              }`}
            >
              From Enrolment
            </button>
            <button
              type="button"
              onClick={() => setCreateMode("manual")}
              className={`fg-btn min-h-[40px] md:min-h-0 px-3.5 py-1.5 text-[13px] font-medium rounded-[5px] cursor-pointer ${
                createMode === "manual"
                  ? "bg-[#18181B] text-white"
                  : "text-[#6E6C68] hover:text-[#171717] hover:bg-[#FAF9F7]"
              }`}
            >
              Manual Line Item
            </button>
          </div>

          {createMode === "enrollment" ? (
            <>
              <div>
                <label className={labelCls}>Student Enrolment *</label>
                <SelectBox
                  required
                  value={enrInvForm.enrollment_id}
                  onChange={(e) =>
                    setEnrInvForm((f) => ({ ...f, enrollment_id: e.target.value }))
                  }
                  className={inputCls}
                >
                  <option value="">Select enrolment</option>
                  {enrollments.map((en) => (
                    <option key={en.id} value={en.id}>
                      {en.enrollment_number} —{" "}
                      {en.student_name || `Student #${en.student_id}`} (
                      {en.course_name_snapshot} · {formatINR(en.total_price)})
                    </option>
                  ))}
                </SelectBox>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>GST Rate (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!enrInvForm.is_taxable}
                    value={enrInvForm.tax_rate_percent}
                    onChange={(e) =>
                      setEnrInvForm((f) => ({
                        ...f,
                        tax_rate_percent: e.target.value,
                      }))
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    Additional Govt RTO Fee (0% Tax)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={enrInvForm.govt_rto_fee_amount}
                    onChange={(e) =>
                      setEnrInvForm((f) => ({
                        ...f,
                        govt_rto_fee_amount: e.target.value,
                      }))
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              {(() => {
                const chosen = enrollments.find(
                  (en) => String(en.id) === enrInvForm.enrollment_id
                );
                if (!chosen) return null;
                const govtInPkg = Number(chosen.included_govt_fee_snapshot || 0);
                if (govtInPkg <= 0) return null;
                const schoolPart = Number(chosen.total_price) - govtInPkg * chosen.quantity;
                return (
                  <div className="rounded-[6px] border border-[#E2DFDA] bg-[#FAF9F7] px-3 py-2 text-xs text-[#44423E]">
                    Package split included inside {formatINR(chosen.total_price)}:{" "}
                    <strong>{formatINR(schoolPart)}</strong> taxable school training fee +{" "}
                    <strong>{formatINR(govtInPkg * chosen.quantity)}</strong> non-taxable Govt/RTO fee allocation. Leave additional fee at ₹0.00 unless billing extra RTO charges.
                  </div>
                );
              })()}
              <label className="flex items-center gap-2 text-xs text-[#57544F]">
                <input
                  type="checkbox"
                  checked={enrInvForm.is_taxable}
                  onChange={(e) =>
                    setEnrInvForm((f) => ({ ...f, is_taxable: e.target.checked }))
                  }
                />
                Apply GST to school training service fee
              </label>
              <div>
                <label className={labelCls}>Due Date</label>
                <input
                  type="date"
                  value={enrInvForm.due_date}
                  onChange={(e) =>
                    setEnrInvForm((f) => ({ ...f, due_date: e.target.value }))
                  }
                  className={inputCls}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className={labelCls}>Student *</label>
                <SelectBox
                  required
                  value={manualInvForm.student_id}
                  onChange={(e) =>
                    setManualInvForm((f) => ({ ...f, student_id: e.target.value }))
                  }
                  className={inputCls}
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.phone})
                    </option>
                  ))}
                </SelectBox>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Revenue Category</label>
                  <select
                    value={manualInvForm.category}
                    onChange={(e) =>
                      setManualInvForm((f) => ({ ...f, category: e.target.value }))
                    }
                    className={inputCls}
                  >
                    <option value="licence_service">Licence Assistance Fee</option>
                    <option value="govt_rto_fee">Government RTO Fee</option>
                    <option value="refresher_lesson">Refresher Lesson</option>
                    <option value="extra_lesson">Extra Lesson</option>
                    <option value="other_service">Other Service</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Unit Price (₹) *</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualInvForm.unit_price}
                    onChange={(e) =>
                      setManualInvForm((f) => ({ ...f, unit_price: e.target.value }))
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Description *</label>
                <input
                  required
                  value={manualInvForm.description}
                  onChange={(e) =>
                    setManualInvForm((f) => ({
                      ...f,
                      description: e.target.value,
                    }))
                  }
                  placeholder="e.g. Pune RTO Car Test Assistance"
                  className={inputCls}
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Generating..." : "Create Invoice"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={`Record Payment — ${selectedInvoice?.invoice_number ?? ""}`}
        subtitle={`Outstanding balance: ${formatINR(selectedInvoice?.outstanding_balance)}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Payment Amount (₹) *</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={payForm.amount}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, amount: e.target.value }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Method *</label>
              <select
                value={payForm.payment_method}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, payment_method: e.target.value }))
                }
                className={inputCls}
              >
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>UPI / Bank Reference</label>
              <input
                value={payForm.reference_number}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, reference_number: e.target.value }))
                }
                placeholder="e.g. UTR987654321"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Idempotency Key</label>
              <input
                value={payForm.idempotency_key}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, idempotency_key: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Recording..." : "Confirm Payment"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title={`Issue Refund — ${selectedInvoice?.invoice_number ?? ""}`}
      >
        <form onSubmit={handleRefund} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Refund Amount (₹) *</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={refundForm.amount}
                onChange={(e) =>
                  setRefundForm((f) => ({ ...f, amount: e.target.value }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Refund Method</label>
              <select
                value={refundForm.refund_method}
                onChange={(e) =>
                  setRefundForm((f) => ({ ...f, refund_method: e.target.value }))
                }
                className={inputCls}
              >
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Reason *</label>
            <input
              required
              value={refundForm.reason}
              onChange={(e) =>
                setRefundForm((f) => ({ ...f, reason: e.target.value }))
              }
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefundOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnDanger}>
              {saving ? "Processing..." : "Confirm Refund"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Receipt Modal */}
      <Modal
        open={!!receiptData}
        onClose={() => setReceiptData(null)}
        title={`Payment Receipt — ${receiptData?.receipt_number ?? ""}`}
      >
        {receiptData && (
          <div className="space-y-3 text-sm">
            <div className="border border-[#EAE8E4] rounded-[6px] p-4 bg-[#FAF9F7] space-y-2">
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Receipt Number</span>
                <span className="font-mono font-semibold text-[#171717]">
                  {receiptData.receipt_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Invoice Reference</span>
                <span className="font-mono text-[#171717]">
                  {receiptData.invoice.invoice_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Paid At</span>
                <span>{formatDateTimeIST(receiptData.paid_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Method</span>
                <span>{humanizeEnum(receiptData.payment_method)}</span>
              </div>
              {receiptData.reference_number && (
                <div className="flex justify-between">
                  <span className="text-[#8A8884]">Transaction Ref</span>
                  <span className="font-mono">
                    {receiptData.reference_number}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#EAE8E4] font-semibold text-base text-[#2F6B45]">
                <span>Amount Paid</span>
                <span>{formatINR(receiptData.amount_paid)}</span>
              </div>
              <div className="flex justify-between text-xs text-[#57544F]">
                <span>Remaining Invoice Balance</span>
                <span>{formatINR(receiptData.invoice.outstanding_balance)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const rec = receiptData;
                  setReceiptData(null);
                  setPrintDoc({
                    open: true,
                    mode: "receipt",
                    invoice: rec.invoice,
                    receipt: rec,
                  });
                }}
                className={btnPrimary}
              >
                <Printer className="w-4 h-4" /> Print / Save Receipt PDF
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Generate Payroll Modal */}
      <Modal
        open={genPayrollOpen}
        onClose={() => setGenPayrollOpen(false)}
        title="Generate Instructor Payroll"
      >
        <form onSubmit={handleGeneratePayroll} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Instructor *</label>
            <select
              required
              value={genPayrollForm.instructor_id}
              onChange={(e) =>
                setGenPayrollForm((f) => ({ ...f, instructor_id: e.target.value }))
              }
              className={inputCls}
            >
              {instructors.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.full_name} ({i.employee_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Period Start *</label>
              <input
                required
                type="date"
                value={genPayrollForm.period_start}
                onChange={(e) =>
                  setGenPayrollForm((f) => ({
                    ...f,
                    period_start: e.target.value,
                  }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Period End *</label>
              <input
                required
                type="date"
                value={genPayrollForm.period_end}
                onChange={(e) =>
                  setGenPayrollForm((f) => ({ ...f, period_end: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Adjustments (₹)</label>
              <input
                type="number"
                step="0.01"
                value={genPayrollForm.adjustments_amount}
                onChange={(e) =>
                  setGenPayrollForm((f) => ({
                    ...f,
                    adjustments_amount: e.target.value,
                  }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Adjustment Notes</label>
              <input
                value={genPayrollForm.adjustment_notes}
                onChange={(e) =>
                  setGenPayrollForm((f) => ({
                    ...f,
                    adjustment_notes: e.target.value,
                  }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGenPayrollOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Calculating..." : "Generate Payroll"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Payroll Modal */}
      <Modal
        open={!!adjustTarget}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust Payroll — ${adjustTarget?.payroll_number ?? ""}`}
      >
        <form onSubmit={handleAdjustPayroll} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Adjustment Amount (₹) *</label>
            <input
              required
              type="number"
              step="0.01"
              value={adjustForm.adjustments_amount}
              onChange={(e) =>
                setAdjustForm((f) => ({
                  ...f,
                  adjustments_amount: e.target.value,
                }))
              }
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Reason / Notes *</label>
            <input
              required
              value={adjustForm.adjustment_notes}
              onChange={(e) =>
                setAdjustForm((f) => ({
                  ...f,
                  adjustment_notes: e.target.value,
                }))
              }
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Saving..." : "Save Adjustment"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Pay Payroll Modal */}
      <Modal
        open={!!payPayrollTarget}
        onClose={() => setPayPayrollTarget(null)}
        title={`Pay Payroll — ${payPayrollTarget?.payroll_number ?? ""}`}
      >
        <form onSubmit={handlePayPayroll} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div className="text-sm text-[#171717] bg-[#FAF9F7] p-3 rounded-[4px] border border-[#EAE8E4]">
            Net Amount Payable:{" "}
            <strong>{formatINR(payPayrollTarget?.net_amount)}</strong>
          </div>
          <div>
            <label className={labelCls}>Bank / Transfer Reference *</label>
            <input
              required
              value={payrollRef}
              onChange={(e) => setPayrollRef(e.target.value)}
              placeholder="e.g. NEFT-2026-8891"
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayPayrollTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Recording..." : "Mark Paid"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Payroll Statement Modal */}
      <Modal
        open={!!selectedPayroll}
        onClose={() => setSelectedPayroll(null)}
        title={`Payroll Statement — ${selectedPayroll?.payroll_number ?? ""}`}
      >
        {selectedPayroll && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 bg-[#FAF9F7] border border-[#EAE8E4] p-3 rounded-[4px]">
              <div>
                <span className="text-[#8A8884] block">Period</span>
                <span className="font-medium">
                  {formatDateIST(selectedPayroll.period_start)} –{" "}
                  {formatDateIST(selectedPayroll.period_end)}
                </span>
              </div>
              <div>
                <span className="text-[#8A8884] block">Model & Rate</span>
                <span className="font-medium">
                  {humanizeEnum(selectedPayroll.compensation_model_snapshot)} @{" "}
                  {formatINR(selectedPayroll.rate_snapshot)}
                </span>
              </div>
              <div>
                <span className="text-[#8A8884] block">Gross Amount</span>
                <span className="font-medium tabular-nums">
                  {formatINR(selectedPayroll.gross_amount)}
                </span>
              </div>
              <div>
                <span className="text-[#8A8884] block">Net Amount</span>
                <span className="font-semibold tabular-nums text-[#171717]">
                  {formatINR(selectedPayroll.net_amount)}
                </span>
              </div>
            </div>
            <div className="font-semibold text-[#57544F]">
              Included Completed Lessons ({selectedPayroll.items.length})
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-[#F0EDE8] border border-[#EAE8E4] rounded-[6px]">
              {selectedPayroll.items.map((it) => (
                <div
                  key={it.id}
                  className="px-3 py-2 flex justify-between items-center"
                >
                  <span>
                    Booking #{it.booking_id} ({it.duration_minutes} mins)
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatINR(it.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <PrintDocumentModal
        open={printDoc.open}
        mode={printDoc.mode}
        invoice={printDoc.invoice}
        receipt={printDoc.receipt}
        onClose={() =>
          setPrintDoc({ open: false, mode: "invoice", invoice: null, receipt: null })
        }
      />
    </div>
  );
}
