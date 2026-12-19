import React from "react";

export function PageHeader({
  breadcrumbs,
  title,
  subtitle,
  actions,
}: {
  breadcrumbs: string[];
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <div className="flex items-center gap-2 text-xs text-[#8A8884] mb-1.5">
        {breadcrumbs.map((crumb, idx) => (
          <React.Fragment key={`${crumb}-${idx}`}>
            {idx > 0 && <span className="text-[#C5C0B8]">/</span>}
            <span
              className={
                idx === breadcrumbs.length - 1
                  ? "text-[#57544F] font-medium"
                  : ""
              }
            >
              {crumb}
            </span>
          </React.Fragment>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] leading-tight text-[#171717]">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[13px] text-[#6E6C68] mt-1">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
