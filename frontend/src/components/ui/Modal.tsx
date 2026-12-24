import React, { useEffect } from "react";
import { X } from "lucide-react";

const MD_MAX_WIDTH: Record<string, string> = {
  "max-w-sm": "md:max-w-sm",
  "max-w-md": "md:max-w-md",
  "max-w-lg": "md:max-w-lg",
  "max-w-xl": "md:max-w-xl",
  "max-w-2xl": "md:max-w-2xl",
  "max-w-3xl": "md:max-w-3xl",
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
      <div
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#171717]/35 backdrop-blur-[1px] p-0 md:p-4 fg-animate-fade"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`w-full ${MD_MAX_WIDTH[maxWidth] || maxWidth} rounded-t-[18px] md:rounded-[10px] border border-b-0 md:border-b border-[#E4E1DC] bg-white shadow-xl flex flex-col max-h-[92dvh] md:max-h-[90vh] overflow-hidden fg-animate-pop fg-mobile-sheet`}
        >
          <div className="md:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
            <span className="w-9 h-1 rounded-full bg-[#DEDAD3]" aria-hidden="true" />
          </div>
          <div className="flex items-start justify-between gap-3 px-4 py-3 md:px-6 md:py-4 border-b border-[#EAE8E4] shrink-0">
            <div className="min-w-0">
              <h2 className="text-[16.5px] md:text-[18px] font-semibold tracking-[-0.02em] text-[#171717] leading-snug">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[12.5px] md:text-[13px] text-[#73706B] mt-0.5 leading-snug">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="fg-press shrink-0 w-[40px] h-[40px] md:w-8 md:h-8 flex items-center justify-center text-[#8A8884] hover:text-[#D94E34] hover:bg-[#FAF9F7] rounded-[6px] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 md:p-6 overflow-y-auto flex-1 overscroll-contain">{children}</div>
          {footer && (
            <div className="px-4 py-3 md:px-6 md:py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3.5 border-t border-[#EAE8E4] bg-[#FAF9F7] flex flex-wrap items-center justify-end gap-2 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  widthClass = "max-w-xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  widthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end md:items-stretch justify-end bg-[#171717]/30 md:bg-[#171717]/25 backdrop-blur-[1px] fg-animate-fade"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${MD_MAX_WIDTH[widthClass] || widthClass} bg-white h-[93dvh] md:h-full rounded-t-[18px] md:rounded-none border-t md:border-t-0 md:border-l border-[#E4E1DC] shadow-2xl flex flex-col overflow-hidden fg-animate-drawer fg-mobile-sheet`}
      >
        <div className="md:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <span className="w-9 h-1 rounded-full bg-[#DEDAD3]" aria-hidden="true" />
        </div>
        <div className="flex items-start justify-between gap-3 px-4 py-3 md:px-6 md:py-4 border-b border-[#EAE8E4] shrink-0">
          <div className="min-w-0">
            <h2 className="text-[16.5px] md:text-[18px] font-semibold tracking-[-0.02em] text-[#171717] leading-snug truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[12.5px] md:text-[13px] text-[#73706B] mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="fg-press shrink-0 w-[40px] h-[40px] md:w-8 md:h-8 flex items-center justify-center text-[#8A8884] hover:text-[#D94E34] hover:bg-[#FAF9F7] rounded-[6px] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 md:p-6 overflow-y-auto flex-1 overscroll-contain">{children}</div>
        {footer && (
          <div className="px-4 py-3 md:px-6 md:py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3.5 border-t border-[#EAE8E4] bg-[#FAF9F7] flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
