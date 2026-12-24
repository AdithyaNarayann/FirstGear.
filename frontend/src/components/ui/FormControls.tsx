import React, { useMemo } from "react";
import { AlertCircle, ChevronDown } from "lucide-react";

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
  "fg-btn fg-btn-primary inline-flex items-center justify-center gap-2 h-11 md:h-10 rounded-[6px] bg-[#18181B] hover:bg-[#111113] text-white text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnSecondary =
  "fg-btn fg-btn-secondary inline-flex items-center justify-center gap-2 h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#FCFBF9] hover:border-[#D94E34]/45 text-[#171717] text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const btnDanger =
  "fg-btn fg-btn-danger inline-flex items-center justify-center gap-2 h-11 md:h-10 rounded-[6px] border border-[#EBD5D2] bg-white hover:bg-[#FEF5F4] hover:border-[#C23B2B]/55 text-[#C23B2B] text-[13.5px] font-medium px-4 disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap";

export const inputCls =
  "w-full min-w-0 max-w-full h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[15px] md:text-[14px] text-[#171717] placeholder:text-[#9C9993] hover:border-[#C5C0B8] focus:outline-none focus:border-[#D94E34] focus:ring-3 focus:ring-[#D94E34]/12 transition-all duration-150";

export const labelCls =
  "block text-[12.5px] font-medium tracking-[0.01em] text-[#57544F] mb-1.5";

export function SelectBox({
  className = "",
  value,
  defaultValue,
  disabled,
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const selectedText = useMemo(() => {
    const targetVal =
      value !== undefined && value !== null
        ? String(value)
        : defaultValue !== undefined && defaultValue !== null
        ? String(defaultValue)
        : "";
    let firstLabel = "";
    let matched: string | null = null;
    const visit = (nodes: React.ReactNode) => {
      React.Children.forEach(nodes, (child) => {
        if (!React.isValidElement(child)) return;
        const props = child.props as {
          value?: string | number;
          children?: React.ReactNode;
        };
        if (child.type === "option") {
          const text = React.Children.toArray(props.children)
            .map((c) => (c === null || c === undefined ? "" : String(c)))
            .join("")
            .replace(/\s+/g, " ")
            .trim();
          if (!firstLabel) firstLabel = text;
          const optVal =
            props.value !== undefined && props.value !== null
              ? String(props.value)
              : text;
          if (optVal === targetVal) {
            matched = text;
          }
        } else if (props?.children) {
          visit(props.children);
        }
      });
    };
    visit(children);
    return matched ?? firstLabel;
  }, [children, value, defaultValue]);

  const baseCls =
    className ||
    "w-full min-w-0 max-w-full h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[15px] md:text-[14px] text-[#171717]";

  return (
    <div
      className={`group box-border relative flex items-center justify-between gap-2 overflow-hidden hover:border-[#C5C0B8] focus-within:border-[#D94E34] focus-within:ring-3 focus-within:ring-[#D94E34]/12 transition-all duration-150 ${
        disabled ? "opacity-55 cursor-not-allowed bg-[#FAF9F7]" : ""
      } ${baseCls}`}
    >
      <span className="min-w-0 flex-1 truncate text-left leading-[1.3] pointer-events-none">
        {selectedText}
      </span>
      <ChevronDown
        className="w-4 h-4 text-[#73706B] shrink-0 pointer-events-none transition-transform duration-150 group-focus-within:rotate-180"
        aria-hidden="true"
      />
      <select
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        {...rest}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
      >
        {children}
      </select>
    </div>
  );
}
