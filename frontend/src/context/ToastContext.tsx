import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

interface ToastItem {
  id: number;
  type: "success" | "error" | "info";
  message: string;
}

interface ToastContextValue {
  notify: (message: string, type?: "success" | "error" | "info") => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(
    (message: string, type: "success" | "error" | "info" = "success") => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-1), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed bottom-[68px] left-3 right-3 md:bottom-5 md:right-5 md:left-auto z-[45] flex flex-col gap-2 md:max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto fg-animate-pop flex items-start gap-2.5 rounded-[8px] border border-l-[3px] px-3.5 py-2.5 text-[13px] shadow-md bg-white ${
              t.type === "error"
                ? "border-[#EBD5D2] border-l-[#C23B2B] text-[#A32E20]"
                : t.type === "success"
                ? "border-[#D5E6DC] border-l-[#157347] text-[#171717]"
                : "border-[#DCE6F7] border-l-[#2563EB] text-[#171717]"
            }`}
          >
            {t.type === "error" ? (
              <AlertCircle className="w-4 h-4 text-[#C23B2B] shrink-0 mt-0.5" />
            ) : t.type === "info" ? (
              <AlertCircle className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#157347] shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() =>
                setToasts((prev) => prev.filter((item) => item.id !== t.id))
              }
              aria-label="Dismiss notification"
              className="fg-press shrink-0 w-7 h-7 -my-1 -mr-1.5 flex items-center justify-center rounded-[5px] text-[#8A8884] hover:text-[#171717] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
