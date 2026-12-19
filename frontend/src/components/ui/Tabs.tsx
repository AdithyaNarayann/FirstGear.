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
  return (
    <div className="border-b border-[#EAE8E4] mb-5 flex items-center gap-6 overflow-x-auto overflow-y-hidden no-scrollbar">
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`pb-2.5 pt-0.5 text-[13px] whitespace-nowrap transition-colors border-b-2 flex items-center gap-1.5 cursor-pointer shrink-0 ${
              active
                ? "border-[#1C1C1B] text-[#171717] font-medium"
                : "border-transparent text-[#8A8884] hover:text-[#171717]"
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full tabular-nums ${
                  active
                    ? "bg-[#EFECE7] text-[#171717]"
                    : "bg-[#F3F1ED] text-[#8A8884]"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
