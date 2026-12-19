import { humanizeEnum } from "../../utils/format";

const STATUS_STYLES: Record<string, string> = {
  // Positive / Done (muted editorial sage)
  active: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  completed: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  paid: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  passed: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  verified: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  available: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  approved: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  converted: "bg-[#F5EBE7] text-[#9E4731] border-[#ECD1C9]",
  dl_issued: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  test_passed: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  sent: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  submitted: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",

  // Active / Planned / Pending (warm sand / terracotta tint)
  in_progress: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  scheduled: "bg-[#F3F1ED] text-[#44423E] border-[#E4E1DB]",
  new: "bg-[#F5EBE7] text-[#9E4731] border-[#ECD1C9]",
  contacted: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  rescheduled: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  trial_scheduled: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  trial_completed: "bg-[#F5EBE7] text-[#9E4731] border-[#ECD1C9]",
  pending: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  pending_payment: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  partially_paid: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  issued: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  draft: "bg-[#F3F1ED] text-[#8A8884] border-[#E4E1DB]",
  in_maintenance: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  on_leave: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  ll_applied: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  ll_issued: "bg-[#F5EBE7] text-[#9E4731] border-[#ECD1C9]",
  dl_eligible: "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]",
  test_scheduled: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",
  requested: "bg-[#FDF6EA] text-[#94611F] border-[#EFE0C4]",

  // Alert / Critical (terracotta)
  breakdown: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  failed: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  rejected: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  cancelled: "bg-[#F3F1ED] text-[#8A8884] border-[#E4E1DB]",
  cancelled_early: "bg-[#F3F1ED] text-[#6E6C68] border-[#E4E1DB]",
  cancelled_late: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  no_show: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  lost: "bg-[#F3F1ED] text-[#8A8884] border-[#E4E1DB]",
  expired: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  ll_expired: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  test_failed: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  unpaid: "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]",
  inactive: "bg-[#F3F1ED] text-[#8A8884] border-[#E4E1DB]",
  refunded: "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]",
  unavailable: "bg-[#F3F1ED] text-[#6E6C68] border-[#E4E1DB]",
};

export function StatusBadge({
  status,
  label,
}: {
  status: string | null | undefined;
  label?: string;
}) {
  const key = (status || "").toLowerCase();
  const cls =
    STATUS_STYLES[key] || "bg-[#F3F1ED] text-[#57544F] border-[#E4E1DB]";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-medium border whitespace-nowrap ${cls}`}
    >
      {label || humanizeEnum(status)}
    </span>
  );
}
