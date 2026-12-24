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
    <>
      {/* Native Mobile 2-Column Compact KPI Grid */}
      <div className="grid md:hidden grid-cols-2 gap-2.5 mb-5 items-stretch">
        {items.map((item, idx) => {
          const spanFull = items.length % 2 === 1 && idx === items.length - 1;
          const cardContent = spanFull ? (
            <div className="flex items-center justify-between gap-3 w-full">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {item.icon && (
                    <span className="text-[#8A8884] shrink-0">{item.icon}</span>
                  )}
                  <span className="text-[11.5px] font-medium text-[#73706B] leading-tight">
                    {item.label}
                  </span>
                </div>
                {item.hint && (
                  <div className="text-[11px] text-[#8A8884] mt-0.5 leading-tight tabular-nums">
                    {item.hint}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[19px] font-semibold tracking-[-0.025em] leading-tight text-[#171717] tabular-nums">
                  {item.value}
                </span>
                {item.onClick && (
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#8A8884] shrink-0" />
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-1.5 w-full min-h-[28px]">
                <span className="text-[11px] font-medium text-[#73706B] leading-[1.25] line-clamp-2">
                  {item.label}
                </span>
                {item.onClick ? (
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#9C9993] shrink-0 mt-0.5" />
                ) : item.icon ? (
                  <span className="text-[#8A8884] shrink-0 mt-0.5">{item.icon}</span>
                ) : null}
              </div>
              <div className="text-[20px] font-semibold tracking-[-0.025em] leading-tight text-[#171717] tabular-nums mt-1.5 truncate w-full">
                {item.value}
              </div>
              {item.hint && (
                <div className="text-[11px] text-[#8A8884] mt-1 leading-tight truncate w-full tabular-nums">
                  {item.hint}
                </div>
              )}
            </>
          );

          if (item.onClick) {
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`fg-press text-left rounded-[10px] border border-[#EAE8E4] bg-white px-3.5 py-3 flex flex-col items-start justify-between active:bg-[#FAF9F7] transition-all cursor-pointer ${
                  spanFull ? "col-span-2 min-h-[58px]" : "min-h-[78px]"
                }`}
              >
                {cardContent}
              </button>
            );
          }

          return (
            <div
              key={item.label}
              className={`rounded-[10px] border border-[#EAE8E4] bg-white px-3.5 py-3 flex flex-col items-start justify-between ${
                spanFull ? "col-span-2 min-h-[58px]" : "min-h-[78px]"
              }`}
            >
              {cardContent}
            </div>
          );
        })}
      </div>

      {/* Desktop KPI Strip (Unchanged) */}
      <div className="hidden md:flex py-5 mb-6 border-y border-[#EAE8E4] flex-col lg:flex-row lg:items-center justify-between gap-6">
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
    </>
  );
}
