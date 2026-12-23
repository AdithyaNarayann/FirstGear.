import { AlertCircle } from "lucide-react";

export function ErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-[6px] border-l-2 border-l-[#C23B2B] border border-[#EBD5D2] bg-[#FEF8F7] px-4 py-3 text-[13px] text-[#A32E20] flex items-start gap-2.5 mb-4 fg-animate-fade">
      <AlertCircle className="w-4 h-4 text-[#C23B2B] shrink-0 mt-0.5" />
      <span className="leading-relaxed">{message}</span>
    </div>
  );
}

export const btnPrimary =
  "fg-btn fg-btn-primary inline-flex items-center justify-center gap-2 h-10 rounded-[6px] bg-[#18181B] hover:bg-[#111113] text-white text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnSecondary =
  "fg-btn fg-btn-secondary inline-flex items-center justify-center gap-2 h-10 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#FCFBF9] hover:border-[#D94E34]/45 text-[#171717] text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnDanger =
  "fg-btn fg-btn-danger inline-flex items-center justify-center gap-2 h-10 rounded-[6px] border border-[#EBD5D2] bg-white hover:bg-[#FEF5F4] hover:border-[#C23B2B]/55 text-[#C23B2B] text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const inputCls =
  "w-full min-w-0 max-w-full h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[14px] text-[#171717] placeholder:text-[#9C9993] truncate hover:border-[#C5C0B8] focus:outline-none focus:border-[#D94E34] focus:ring-3 focus:ring-[#D94E34]/12 transition-all duration-150";

export const labelCls =
  "block text-[12.5px] font-medium tracking-[0.01em] text-[#57544F] mb-1.5";
