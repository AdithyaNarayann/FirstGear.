import { useCallback, useLayoutEffect, useRef, useState } from "react";

export interface TabDef {
  id: string;
  label: string;
  mobileLabel?: string;
  count?: number;
}

export function Tabs({
  tabs,
  activeTab,
  onChange,
}: {
  tabs: TabDef[];
  activeTab: string;
  onChange: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const syncIndicator = useCallback(() => {
    const activeEl = btnRefs.current[activeTab];
    if (!activeEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    syncIndicator();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncIndicator());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncIndicator, tabs]);

  return (
    <>
      {/* Native Mobile Wrapped Pill Tabs (<768px) */}
      <div className="flex md:hidden flex-wrap gap-1 mb-4">
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`fg-press min-h-[38px] px-2.5 py-1.5 rounded-[9px] border text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-all duration-200 cursor-pointer ${
                active
                  ? "bg-[#18181B] border-[#18181B] text-white shadow-xs"
                  : "bg-white border-[#EAE8E4] text-[#57544F] active:bg-[#F3F1ED]"
              }`}
            >
              <span>{tab.mobileLabel || tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                    active
                      ? "bg-white/15 text-[#F5B0A1] font-semibold"
                      : "bg-[#F3F1ED] text-[#73706B]"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Desktop Animated Underline Tabs (Unchanged >= 768px) */}
      <div
        ref={containerRef}
        className="hidden md:flex relative border-b border-[#EAE8E4] mb-6 items-center gap-7"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                btnRefs.current[tab.id] = node;
              }}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`fg-press group relative pb-3 pt-1 px-1 -mx-1 text-[14.5px] whitespace-nowrap transition-all duration-150 flex items-center gap-1.5 cursor-pointer shrink-0 rounded-t-[5px] ${
                active
                  ? "text-[#171717] font-semibold"
                  : "text-[#8A8884] font-medium hover:text-[#171717]"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-[12px] tabular-nums transition-colors duration-150 ${
                    active
                      ? "text-[#D94E34] font-semibold"
                      : "text-[#9C9993] group-hover:text-[#57544F]"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
        {indicator.width > 0 && (
          <span
            aria-hidden="true"
            style={{
              width: `${indicator.width}px`,
              transform: `translateX(${indicator.left}px)`,
            }}
            className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#D94E34] rounded-full transition-all duration-220 ease-[cubic-bezier(0.22,1.15,0.36,1)]"
          />
        )}
      </div>
    </>
  );
}
