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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-white rounded-[10px] border border-[#E4E1DC] shadow-2xl overflow-hidden">
        <div className="fg-no-print flex items-center justify-between px-6 py-3.5 border-b border-[#EAE8E4] bg-[#FAF9F7]">
          <span className="text-[13.5px] font-medium text-[#171717]">
            {isReceipt
              ? `Payment Receipt · ${receipt.receipt_number}`
              : `Tax Invoice · ${invoice.invoice_number}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className={btnPrimary + " !h-8 !text-[12.5px]"}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className={btnSecondary + " !h-8 !text-[12.5px]"}
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
        </div>

        <div className="p-8 text-[#171717] space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAE8E4] pb-5">
            <div>
              <h1 className="text-[22px] font-bold tracking-[-0.02em]">
                FirstGear Driving School
              </h1>
              <p className="text-[12.5px] text-[#57544F] mt-0.5">
                Pune Flagship Training Centre · Operating Hours: 06:00 – 20:00 IST
              </p>
              <p className="text-[12px] text-[#73706B]">
                Learner Training Services & RTO Documentation Support
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8A8884]">
                {isReceipt ? "OFFICIAL PAYMENT RECEIPT" : "GST & FEE TAX INVOICE"}
              </div>
              <div className="text-[16px] font-bold tabular-nums mt-0.5">
                {isReceipt ? receipt.receipt_number : invoice.invoice_number}
              </div>
              <div className="text-[12px] text-[#57544F] mt-0.5">
                {isReceipt
                  ? `Paid: ${formatDateTimeIST(receipt.paid_at)}`
                  : `Issued: ${formatDateIST(invoice.issued_at)}`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-[13px] bg-[#FAF9F7] border border-[#EAE8E4] rounded-[6px] p-4">
            <div>
              <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8884] font-semibold">
                Billed To Learner
              </div>
              <div className="font-semibold text-[14px] mt-1">
                {invoice.student_name || `Student #${invoice.student_id}`}
              </div>
              <div className="text-[#57544F] text-[12px]">
                Invoice Ref: {invoice.invoice_number} · Status:{" "}
                {humanizeEnum(invoice.status)}
              </div>
            </div>
            {isReceipt ? (
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8884] font-semibold">
                  Payment Details
                </div>
                <div className="font-semibold text-[15px] tabular-nums mt-1">
                  {formatINR(receipt.amount_paid)} ({humanizeEnum(receipt.payment_method)})
                </div>
                <div className="text-[#57544F] text-[12px]">
                  Ref: {receipt.reference_number || "—"}
                </div>
              </div>
            ) : (
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-[0.05em] text-[#8A8884] font-semibold">
                  Balance Summary
                </div>
                <div className="font-semibold text-[15px] tabular-nums mt-1">
                  Outstanding: {formatINR(invoice.outstanding_balance)}
                </div>
                <div className="text-[#57544F] text-[12px]">
                  Due Date: {formatDateIST(invoice.due_date)}
                </div>
              </div>
            )}
          </div>

          <div>
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-[#E2DFDA] text-[11.5px] uppercase tracking-[0.04em] text-[#73706B]">
                  <th className="py-2 text-left">Description</th>
                  <th className="py-2 text-center">Category</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Unit (INR)</th>
                  <th className="py-2 text-right">GST</th>
                  <th className="py-2 text-right">Total (INR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE8E4]">
                {invoice.line_items.map((li) => (
                  <tr key={li.id}>
                    <td className="py-2.5 pr-3 font-medium">
                      {li.description}
                      {li.is_govt_fee && (
                        <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-[#F3F1ED] text-[#57544F]">
                          Tax-Exempt Govt/RTO Fee
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-center text-[#57544F]">
                      {humanizeEnum(li.category)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{li.quantity}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {formatINR(li.unit_price)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[#57544F]">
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

          <div className="flex flex-col md:flex-row justify-between gap-6 border-t border-[#EAE8E4] pt-4">
            <div className="flex-1 text-[12px] text-[#57544F]">
              <div className="font-semibold text-[#171717] mb-1.5">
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
              <div className="flex justify-between text-[#57544F]">
                <span>School Service Subtotal</span>
                <span className="tabular-nums">{formatINR(invoice.subtotal_amount)}</span>
              </div>
              <div className="flex justify-between text-[#57544F]">
                <span>Applicable GST Total</span>
                <span className="tabular-nums">{formatINR(invoice.tax_amount)}</span>
              </div>
              <div className="flex justify-between text-[#57544F]">
                <span>Govt / RTO Statutory Fee (Separate)</span>
                <span className="tabular-nums">{formatINR(invoice.govt_fee_amount)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[14.5px] border-t border-[#E2DFDA] pt-1.5">
                <span>Invoice Total</span>
                <span className="tabular-nums">{formatINR(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between text-[#2F6B45]">
                <span>Paid (Net of Refunds)</span>
                <span className="tabular-nums">
                  {formatINR(Number(invoice.paid_amount) - Number(invoice.refunded_amount))}
                </span>
              </div>
              <div className="flex justify-between font-bold text-[#9E3F2B]">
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
