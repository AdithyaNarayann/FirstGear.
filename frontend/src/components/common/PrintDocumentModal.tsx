import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import type { Invoice, PaymentRecord } from "../../types/api";
import { formatDateIST, formatDateTimeIST, formatINR, humanizeEnum } from "../../utils/format";
import { btnPrimary, btnSecondary } from "../ui/FormControls";

interface PrintDocumentModalProps {
  open: boolean;
  mode: "invoice" | "receipt";
  invoice: Invoice | null;
  receipt?: {
    receipt_number: string;
    paid_at: string;
    amount_paid: string;
    payment_method: string;
    reference_number: string | null;
  } | null;
  onClose: () => void;
}

export function PrintDocumentModal({
  open,
  mode,
  invoice,
  receipt,
  onClose,
}: PrintDocumentModalProps) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("fg-print-active");
    return () => {
      document.body.classList.remove("fg-print-active");
    };
  }, [open]);

  if (!open || !invoice) return null;

  const isReceipt = mode === "receipt" && receipt;

  const sheet = (
    <div
      id="fg-print-portal"
      className="fixed inset-0 z-50 flex items-start md:items-center justify-center bg-[#141413]/40 p-2 md:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl my-auto bg-white rounded-[10px] border border-[#E2E1DC] shadow-2xl overflow-hidden">
        <div className="fg-no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-6 md:py-3.5 border-b border-[#E6E5E2] bg-[#FAFAFA]">
          <span className="text-[13px] md:text-[13.5px] font-medium text-[#141413] truncate">
            {isReceipt
              ? `Payment Receipt · ${receipt.receipt_number}`
              : `Tax Invoice · ${invoice.invoice_number}`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className={btnPrimary + " !h-[40px] md:!h-8 !text-[12.5px] !px-3"}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className={btnSecondary + " !h-[40px] md:!h-8 !text-[12.5px] !px-3"}
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
        </div>

        <div className="p-4 md:p-8 text-[#141413] space-y-5 md:space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E6E5E2] pb-5">
            <div>
              <h1 className="text-[20px] md:text-[22px] font-bold tracking-[-0.02em]">
                FirstGear Driving School
              </h1>
              <p className="text-[12.5px] text-[#575652] mt-0.5">
                Pune Flagship Training Centre · Operating Hours: 06:00 – 20:00 IST
              </p>
              <p className="text-[12px] text-[#6B6A65]">
                Learner Training Services & RTO Documentation Support
              </p>
            </div>
            <div className="sm:text-right">
              <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8A8984]">
                {isReceipt ? "OFFICIAL PAYMENT RECEIPT" : "GST & FEE TAX INVOICE"}
              </div>
              <div className="text-[16px] font-bold tabular-nums mt-0.5">
                {isReceipt ? receipt.receipt_number : invoice.invoice_number}
              </div>
              <div className="text-[12px] text-[#575652] mt-0.5">
                {isReceipt
                  ? `Paid: ${formatDateTimeIST(receipt.paid_at)}`
                  : `Issued: ${formatDateIST(invoice.issued_at)}`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px] bg-[#FAFAFA] border border-[#E6E5E2] rounded-[6px] p-3.5 md:p-4">
            <div>
              <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8984] font-semibold">
                Billed To Learner
              </div>
              <div className="font-semibold text-[14px] mt-1">
                {invoice.student_name || `Student #${invoice.student_id}`}
              </div>
              <div className="text-[#575652] text-[12px]">
                Invoice Ref: {invoice.invoice_number} · Status:{" "}
                {humanizeEnum(invoice.status)}
              </div>
            </div>
            {isReceipt ? (
              <div className="sm:text-right">
                <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8984] font-semibold">
                  Payment Details
                </div>
                <div className="font-semibold text-[15px] tabular-nums mt-1">
                  {formatINR(receipt.amount_paid)} ({humanizeEnum(receipt.payment_method)})
                </div>
                <div className="text-[#575652] text-[12px]">
                  Ref: {receipt.reference_number || "—"}
                </div>
              </div>
            ) : (
              <div className="sm:text-right">
                <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8984] font-semibold">
                  Balance Summary
                </div>
                <div className="font-semibold text-[15px] tabular-nums mt-1">
                  Outstanding: {formatINR(invoice.outstanding_balance)}
                </div>
                <div className="text-[#575652] text-[12px]">
                  Due Date: {formatDateIST(invoice.due_date)}
                </div>
              </div>
            )}
          </div>

          <div className="md:hidden print:hidden space-y-2">
            {invoice.line_items.map((li) => (
              <div
                key={li.id}
                className="rounded-[6px] border border-[#E6E5E2] bg-[#FAFAFA] p-3 text-[12.5px] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-[#141413] leading-snug">
                    {li.description}
                  </div>
                  <span className="font-semibold tabular-nums shrink-0 text-[#141413]">
                    {formatINR(li.line_total)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-[#575652]">
                  <span>
                    {humanizeEnum(li.category)} · {li.quantity} × {formatINR(li.unit_price)}
                  </span>
                  <span>
                    {li.is_taxable
                      ? `GST ${li.tax_rate_percent}% (${formatINR(li.line_tax)})`
                      : "Tax-Exempt"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block print:block overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[540px] text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-[#E2E1DC] text-[11.5px] uppercase tracking-[0.04em] text-[#6B6A65]">
                  <th className="py-2 text-left">Description</th>
                  <th className="py-2 text-center">Category</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Unit (INR)</th>
                  <th className="py-2 text-right">GST</th>
                  <th className="py-2 text-right">Total (INR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E5E2]">
                {invoice.line_items.map((li) => (
                  <tr key={li.id}>
                    <td className="py-2.5 pr-3 font-medium">
                      {li.description}
                      {li.is_govt_fee && (
                        <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-[#F2F2EF] text-[#575652]">
                          Tax-Exempt Govt/RTO Fee
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-center text-[#575652]">
                      {humanizeEnum(li.category)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{li.quantity}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {formatINR(li.unit_price)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[#575652]">
                      {li.is_taxable
                        ? `${li.tax_rate_percent}% (${formatINR(li.line_tax)})`
                        : "Exempt (0%)"}
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-medium">
                      {formatINR(li.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col md:flex-row justify-between gap-6 border-t border-[#E6E5E2] pt-4">
            <div className="flex-1 text-[12px] text-[#575652]">
              <div className="font-semibold text-[#141413] mb-1.5">
                Payments Recorded ({invoice.payments.length})
              </div>
              {invoice.payments.length === 0 ? (
                <div>No payments recorded yet.</div>
              ) : (
                <ul className="space-y-1">
                  {invoice.payments.map((p: PaymentRecord) => (
                    <li key={p.id} className="tabular-nums">
                      {p.receipt_number} · {formatINR(p.amount)} via{" "}
                      {humanizeEnum(p.payment_method)} ({formatDateIST(p.paid_at)})
                      {p.reference_number ? ` · Ref: ${p.reference_number}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="w-full md:w-72 space-y-1.5 text-[13px]">
              <div className="flex justify-between text-[#575652]">
                <span>School Service Subtotal</span>
                <span className="tabular-nums">{formatINR(invoice.subtotal_amount)}</span>
              </div>
              <div className="flex justify-between text-[#575652]">
                <span>Applicable GST Total</span>
                <span className="tabular-nums">{formatINR(invoice.tax_amount)}</span>
              </div>
              <div className="flex justify-between text-[#575652]">
                <span>Govt / RTO Statutory Fee (Separate)</span>
                <span className="tabular-nums">{formatINR(invoice.govt_fee_amount)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[14.5px] border-t border-[#E2E1DC] pt-1.5">
                <span>Invoice Total</span>
                <span className="tabular-nums">{formatINR(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between text-[#1F5D3A]">
                <span>Paid (Net of Refunds)</span>
                <span className="tabular-nums">
                  {formatINR(Number(invoice.paid_amount) - Number(invoice.refunded_amount))}
                </span>
              </div>
              <div className="flex justify-between font-bold text-[#942F22]">
                <span>Outstanding Balance</span>
                <span className="tabular-nums">{formatINR(invoice.outstanding_balance)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(sheet, document.body);
}
