import { useCallback, useLayoutEffect, useRef, useState } from "react";

export interface TabDef {
  id: string;
  label: string;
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
    <div
      ref={containerRef}
      className="relative border-b border-[#EAE8E4] mb-6 flex items-center gap-7 overflow-x-auto overflow-y-hidden no-scrollbar"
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
  );
}
