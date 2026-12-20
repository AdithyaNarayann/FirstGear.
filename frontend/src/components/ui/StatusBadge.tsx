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
]);

const ACTIVE_PENDING_STATUSES = new Set([
  "new",
  "scheduled",
  "rescheduled",
  "trial_scheduled",
  "trial_completed",
  "in_progress",
  "pending",
  "processing",
  "retry_scheduled",
  "pending_payment",
  "partially_paid",
  "issued",
  "in_maintenance",
  "on_leave",
  "ll_applied",
  "ll_issued",
  "dl_eligible",
  "test_scheduled",
  "requested",
  "offered",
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
]);

export function StatusBadge({
  status,
  label,
}: {
  status: string | null | undefined;
  label?: string;
}) {
  const key = (status || "").toLowerCase();

  let dotCls = "bg-[#8A8884]";
  let wrapCls = "bg-white text-[#44423E] border-[#E4E1DB]";

  if (CRITICAL_STATUSES.has(key)) {
    dotCls = "bg-[#B5503A]";
    wrapCls = "bg-white text-[#9E3F2B] border-[#E2D4D0]";
  } else if (POSITIVE_STATUSES.has(key)) {
    dotCls = "bg-[#2F6B45]";
    wrapCls = "bg-white text-[#171717] border-[#E2DFDA]";
  } else if (ACTIVE_PENDING_STATUSES.has(key)) {
    dotCls = "bg-[#C27828]";
    wrapCls = "bg-white text-[#171717] border-[#E2DFDA]";
  }

  return (
    <span
      className={`group/badge inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[5px] text-[12px] font-medium border whitespace-nowrap transition-all duration-150 hover:border-[#C5C0B8] ${wrapCls}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 transition-transform duration-150 group-hover/badge:scale-125 ${dotCls}`}
      />
      <span>{label || humanizeEnum(status)}</span>
    </span>
  );
}
