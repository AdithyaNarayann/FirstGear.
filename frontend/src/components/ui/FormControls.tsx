import { AlertCircle } from "lucide-react";

export function ErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-[6px] border border-[#DFD2CE] bg-[#FAF9F7] px-4 py-3 text-[13px] text-[#9E3F2B] flex items-start gap-2.5 mb-4">
      <AlertCircle className="w-4 h-4 text-[#9E3F2B] shrink-0 mt-0.5" />
      <span className="leading-relaxed">{message}</span>
    </div>
  );
}

export const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-10 rounded-[6px] bg-[#1C1C1B] hover:bg-black active:scale-[0.98] text-white text-[13.5px] font-medium px-4 transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnSecondary =
  "inline-flex items-center justify-center gap-2 h-10 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#F5F3EF] hover:border-[#C5C0B8] active:scale-[0.98] text-[#171717] text-[13.5px] font-medium px-4 transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnDanger =
  "inline-flex items-center justify-center gap-2 h-10 rounded-[6px] border border-[#DFD2CE] bg-white hover:bg-[#FBF0ED] hover:border-[#B5503A]/45 active:scale-[0.98] text-[#9E3F2B] text-[13.5px] font-medium px-4 transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const inputCls =
  "w-full min-w-0 max-w-full h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[14px] text-[#171717] placeholder:text-[#9C9993] truncate hover:border-[#C5C0B8] focus:outline-none focus:border-[#1C1C1B] focus:ring-2 focus:ring-[#1C1C1B]/5 transition-all duration-150";

export const labelCls =
  "block text-[12.5px] font-medium tracking-[0.01em] text-[#57544F] mb-1.5";
