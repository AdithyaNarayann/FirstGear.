import React, { useEffect } from "react";
import { X } from "lucide-react";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/35 backdrop-blur-[1px] p-4 fg-animate-fade"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${maxWidth} rounded-[10px] border border-[#E4E1DC] bg-white shadow-xl flex flex-col max-h-[90vh] fg-animate-pop`}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-[#EAE8E4]">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#171717]">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[13px] text-[#73706B] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="fg-press text-[#8A8884] hover:text-[#D94E34] hover:bg-[#FAF9F7] rounded-[5px] p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-6 py-3.5 border-t border-[#EAE8E4] bg-[#FAF9F7] flex items-center justify-end gap-2">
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
      className="fixed inset-0 z-50 flex justify-end bg-[#171717]/25 backdrop-blur-[1px] fg-animate-fade"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${widthClass} bg-white h-full border-l border-[#E4E1DC] shadow-2xl flex flex-col fg-animate-drawer`}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-[#EAE8E4]">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[#171717]">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[13px] text-[#73706B] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="fg-press text-[#8A8884] hover:text-[#D94E34] hover:bg-[#FAF9F7] rounded-[5px] p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-6 py-3.5 border-t border-[#EAE8E4] bg-[#FAF9F7] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
