import { humanizeEnum } from "../../utils/format";

const POSITIVE_STATUSES = new Set([
  "active",
  "paid",
  "passed",
  "verified",
  "available",
  "approved",
  "dl_issued",
  "test_passed",
  "submitted",
  "converted",
  "completed",
  "sent",
  "accepted",
  "instructor",
  "vehicle",
  "insurance",
  "puc",
]);

const SCHEDULED_STATUSES = new Set([
  "scheduled",
  "rescheduled",
  "trial_scheduled",
  "test_scheduled",
  "rto_test_scheduled",
  "ll_applied",
  "ll_issued",
  "dl_applied",
  "dl_eligible",
  "issued",
  "offered",
  "requested",
  "student",
  "fuel",
]);

const CAUTION_STATUSES = new Set([
  "partially_paid",
  "pending",
  "pending_payment",
  "processing",
  "retry_scheduled",
  "in_progress",
  "in_maintenance",
  "on_leave",
  "new",
  "contacted",
  "trial_completed",
  "disputed",
  "needs_practice",
  "maintenance",
  "repair",
  "enquiry",
  "receptionist",
]);

const CRITICAL_STATUSES = new Set([
  "breakdown",
  "failed",
  "rejected",
  "cancelled_late",
  "no_show",
  "expired",
  "ll_expired",
  "test_failed",
  "unpaid",
  "declined",
  "lost",
  "absent",
  "fine",
  "admin",
]);

const VIOLET_STATUSES = new Set(["parent"]);

export function getStatusTextClass(status: string | null | undefined): string {
  const key = (status || "").toLowerCase();
  if (CRITICAL_STATUSES.has(key)) return "text-[#C23B2B]";
  if (POSITIVE_STATUSES.has(key)) return "text-[#157347]";
  if (SCHEDULED_STATUSES.has(key)) return "text-[#1D4ED8]";
  if (CAUTION_STATUSES.has(key)) return "text-[#B45309]";
  if (VIOLET_STATUSES.has(key)) return "text-[#6D28D9]";
  return "text-[#6B6760]";
}

export function StatusBadge({
  status,
  label,
  className = "",
}: {
  status: string | null | undefined;
  label?: string;
  className?: string;
}) {
  const textCls = getStatusTextClass(status);

  return (
    <span
      className={`inline-flex items-center text-[12.5px] font-medium tracking-[-0.005em] whitespace-nowrap transition-colors duration-150 ${textCls} ${className}`}
    >
      {label || humanizeEnum(status)}
    </span>
  );
}
