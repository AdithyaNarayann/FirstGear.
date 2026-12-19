import { AlertCircle } from "lucide-react";

export function ErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-[6px] border border-[#ECD1C9] bg-[#FBF0ED] px-3.5 py-2.5 text-xs text-[#9E3F2B] flex items-start gap-2 mb-4">
      <AlertCircle className="w-4 h-4 text-[#B5503A] shrink-0 mt-0.5" />
      <span className="leading-relaxed">{message}</span>
    </div>
  );
}

export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 h-9 rounded-[6px] bg-[#1C1C1B] hover:bg-black text-white text-xs font-medium px-3.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap";

export const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 h-9 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#F5F3EF] text-[#171717] text-xs font-medium px-3.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap";

export const btnDanger =
  "inline-flex items-center justify-center gap-1.5 h-9 rounded-[6px] border border-[#ECD1C9] bg-[#FBF0ED] hover:bg-[#F6E2DC] text-[#B5503A] text-xs font-medium px-3.5 transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap";

export const inputCls =
  "w-full h-9 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-[13px] text-[#171717] placeholder:text-[#9C9993] focus:outline-none focus:border-[#1C1C1B] transition-colors";

export const labelCls = "block text-xs font-medium text-[#57544F] mb-1.5";
