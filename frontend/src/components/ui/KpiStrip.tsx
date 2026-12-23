import React, { useState } from "react";
import { ArrowUpRight } from "lucide-react";

export interface KpiItem {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  hint?: string;
  onClick?: () => void;
}

export function KpiStrip({
  items,
  sparkline,
  sparklineLabel,
}: {
  items: KpiItem[];
  sparkline?: number[];
  sparklineLabel?: string;
}) {
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);
  const maxVal = sparkline && sparkline.length > 0 ? Math.max(...sparkline, 1) : 1;

  const colsCls =
    items.length <= 2
      ? "sm:grid-cols-2"
      : items.length === 3
      ? "sm:grid-cols-3"
      : items.length === 5
      ? "sm:grid-cols-2 lg:grid-cols-5"
      : "sm:grid-cols-2 lg:grid-cols-4";

  return (
    <div className="py-5 mb-6 border-y border-[#EAE8E4] flex flex-col lg:flex-row lg:items-center justify-between gap-6">
      <div
        className={`flex-1 min-w-0 grid grid-cols-1 ${colsCls} gap-y-5 items-stretch`}
      >
        {items.map((item, idx) => {
          const borderCls =
            idx === 0
              ? "lg:pr-6"
              : "lg:border-l lg:border-[#EAE8E4] lg:pl-6 lg:pr-6";
          const inner = (
            <>
              <div className="w-full flex items-center justify-between gap-2 text-[12px] font-medium tracking-[0.02em] text-[#73706B] mb-2 leading-snug">
                <span>{item.label}</span>
                {item.onClick && (
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#8A8884] opacity-0 -translate-x-0.5 translate-y-0.5 group-hover:opacity-100 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:text-[#D94E34] transition-all duration-150 shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-2 min-h-[34px]">
                {item.icon && (
                  <span className="text-[#8A8884] group-hover:text-[#D94E34] transition-colors duration-150 shrink-0">
                    {item.icon}
                  </span>
                )}
                <span className="text-[30px] font-semibold tracking-[-0.03em] leading-none text-[#171717] tabular-nums">
                  {item.value}
                </span>
              </div>
              {item.hint && (
                <div className="text-[12.5px] text-[#8A8884] mt-2.5 leading-snug tabular-nums">
                  {item.hint}
                </div>
              )}
            </>
          );

          if (item.onClick) {
            return (
              <div key={item.label} className={borderCls}>
                <button
                  type="button"
                  onClick={item.onClick}
                  className="fg-press group w-full text-left flex flex-col justify-start items-start px-2.5 py-1.5 -mx-2.5 -my-1.5 rounded-[6px] hover:bg-[#FAF9F7] transition-all duration-150 cursor-pointer"
                >
                  {inner}
                </button>
              </div>
            );
          }

          return (
            <div
              key={item.label}
              className={`flex flex-col justify-start items-start py-0.5 ${borderCls}`}
            >
              {inner}
            </div>
          );
        })}
      </div>

      {sparkline && sparkline.length > 0 && (
        <div
          onMouseLeave={() => setHoveredBar(null)}
          className="hidden lg:flex flex-col items-end pr-1 shrink-0"
        >
          <div className="flex items-end gap-1 h-10">
            {sparkline.map((v, i) => {
              const pct = Math.max(12, Math.round((v / maxVal) * 100));
              const active = hoveredBar === i;
              return (
                <div
                  key={i}
                  onMouseEnter={() => setHoveredBar(i)}
                  style={{ height: `${pct}%` }}
                  className={`w-2 rounded-t-[2px] origin-bottom transition-all duration-150 ${
                    active
                      ? "bg-[#2563EB] scale-y-110"
                      : v === maxVal
                      ? "bg-[#D94E34]"
                      : "bg-[#DFDCD5] hover:bg-[#93C5FD]"
                  }`}
                  title={String(v)}
                />
              );
            })}
          </div>
          {(sparklineLabel || hoveredBar !== null) && (
            <span className="text-[12px] text-[#8A8884] mt-1.5 tabular-nums">
              {hoveredBar !== null
                ? `${sparkline[hoveredBar]} recorded`
                : sparklineLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
