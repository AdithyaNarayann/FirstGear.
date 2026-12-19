import React from "react";

export interface KpiItem {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  hint?: string;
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
  const maxVal = sparkline && sparkline.length > 0 ? Math.max(...sparkline, 1) : 1;

  return (
    <div className="flex flex-wrap items-center justify-between gap-6 py-4 mb-6 border-y border-[#EAE8E4]">
      <div className="flex flex-wrap items-center divide-x divide-[#EAE8E4]">
        {items.map((item, idx) => (
          <div
            key={item.label}
            className={`${idx === 0 ? "pr-7" : "px-7"} py-1`}
          >
            <div className="text-xs text-[#6E6C68] mb-1.5 flex items-center gap-1.5">
              <span>{item.label}</span>
            </div>
            <div className="flex items-baseline gap-2">
              {item.icon && (
                <span className="text-[#8A8884] self-center">{item.icon}</span>
              )}
              <span className="text-[26px] font-medium tracking-[-0.02em] leading-none text-[#171717] tabular-nums">
                {item.value}
              </span>
            </div>
            {item.hint && (
              <div className="text-[11px] text-[#8A8884] mt-1.5">
                {item.hint}
              </div>
            )}
          </div>
        ))}
      </div>

      {sparkline && sparkline.length > 0 && (
        <div className="hidden lg:flex flex-col items-end pr-1">
          <div className="flex items-end gap-1 h-9">
            {sparkline.map((v, i) => {
              const pct = Math.max(12, Math.round((v / maxVal) * 100));
              return (
                <div
                  key={i}
                  style={{ height: `${pct}%` }}
                  className={`w-2 rounded-t-[2px] ${
                    v === maxVal ? "bg-[#B5503A]" : "bg-[#E6E3DC]"
                  }`}
                  title={String(v)}
                />
              );
            })}
          </div>
          {sparklineLabel && (
            <span className="text-[11px] text-[#8A8884] mt-1">
              {sparklineLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
