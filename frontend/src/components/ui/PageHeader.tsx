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
    <div className="mb-4 md:mb-7">
      <div className="hidden md:flex items-center gap-2 text-[12.5px] text-[#8A8884] mb-1.5">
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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 md:gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] md:text-[32px] font-semibold tracking-[-0.025em] md:tracking-[-0.03em] leading-[1.2] md:leading-[1.15] text-[#171717]">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[13px] md:text-[14.5px] text-[#6E6C68] mt-1 md:mt-1.5 leading-snug md:leading-relaxed line-clamp-2 md:line-clamp-none">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 md:gap-2.5 w-full sm:w-auto sm:shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
