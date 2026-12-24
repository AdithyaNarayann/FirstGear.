import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, AlertCircle } from "lucide-react";

export interface ColumnDef<T> {
  key: string;
  header: string;
  className?: string;
  render: (row: T) => React.ReactNode;
}
export type Column<T> = ColumnDef<T>;

export function DataTable<T>({
  columns,
  rows,
  keyField,
  loading = false,
  error = null,
  emptyTitle = "No records found",
  emptySubtitle = "Try adjusting filters or creating a new record.",
  onRowClick,
  page,
  pageSize,
  total,
  onPageChange,
  clientPageSize = 10,
  maxBodyHeight = "none",
  mobileRender,
}: {
  columns: ColumnDef<T>[];
  rows: T[];
  keyField: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  emptyTitle?: string;
  emptySubtitle?: string;
  onRowClick?: (row: T) => void;
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (nextPage: number) => void;
  clientPageSize?: number;
  maxBodyHeight?: string;
  mobileRender?: (row: T) => React.ReactNode;
}) {
  const [clientPage, setClientPage] = useState(1);

  const hasServerPagination =
    page !== undefined &&
    pageSize !== undefined &&
    total !== undefined &&
    onPageChange !== undefined;

  const useClientPagination =
    !hasServerPagination && clientPageSize > 0 && rows.length > clientPageSize;

  const clientTotalPages = useClientPagination
    ? Math.max(1, Math.ceil(rows.length / clientPageSize))
    : 1;

  useEffect(() => {
    if (clientPage > clientTotalPages) {
      setClientPage(1);
    }
  }, [clientPage, clientTotalPages]);

  if (error) {
    return (
      <div className="rounded-[8px] border border-[#EBD5D2] border-l-[3px] border-l-[#C23B2B] bg-[#FEF8F7] p-4 flex items-center gap-2.5 text-sm text-[#A32E20]">
        <AlertCircle className="w-4 h-4 text-[#C23B2B] shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const effectivePage = hasServerPagination ? page! : Math.min(clientPage, clientTotalPages);
  const effectivePageSize = hasServerPagination ? pageSize! : clientPageSize;
  const effectiveTotal = hasServerPagination ? total! : rows.length;
  const handlePageChange = hasServerPagination ? onPageChange! : setClientPage;

  const showPagination = hasServerPagination || useClientPagination;
  const visibleRows = useClientPagination
    ? rows.slice((effectivePage - 1) * clientPageSize, effectivePage * clientPageSize)
    : rows;

  const startNum =
    showPagination && effectiveTotal > 0
      ? (effectivePage - 1) * effectivePageSize + 1
      : 0;
  const endNum = showPagination
    ? Math.min(effectivePage * effectivePageSize, effectiveTotal)
    : visibleRows.length;
  const totalPages = showPagination
    ? Math.max(1, Math.ceil(effectiveTotal / effectivePageSize))
    : 1;

  const heightCls = maxBodyHeight === "none" ? "" : maxBodyHeight;

  return (
    <div>
      {/* Native Mobile Card List */}
      <div className="md:hidden fg-animate-fade">
        {loading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 space-y-2.5"
              >
                <div className="h-4 bg-[#F3F1ED] rounded animate-pulse w-1/2" />
                <div className="h-3 bg-[#F3F1ED] rounded animate-pulse w-3/4" />
              </div>
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="rounded-[10px] border border-[#EAE8E4] bg-white px-4 py-10 text-center">
            <p className="text-[15px] font-semibold tracking-[-0.015em] text-[#171717]">
              {emptyTitle}
            </p>
            <p className="text-[12.5px] text-[#8A8884] mt-1">{emptySubtitle}</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleRows.map((row) => (
              <div
                key={keyField(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 text-[13.5px] text-[#171717] transition-colors ${
                  onRowClick
                    ? "fg-press active:bg-[#FAF9F7] cursor-pointer"
                    : ""
                }`}
              >
                {mobileRender ? (
                  mobileRender(row)
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 font-medium">
                        {columns[0]?.render(row)}
                      </div>
                      {columns.length > 1 && (
                        <div className="shrink-0">
                          {columns[columns.length - 1]?.render(row)}
                        </div>
                      )}
                    </div>
                    {columns.length > 2 && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2 border-t border-[#F0EDE8] text-[12px]">
                        {columns.slice(1, -1).map((col) => (
                          <div key={col.key} className="min-w-0">
                            {col.header && (
                              <div className="text-[10.5px] uppercase tracking-[0.04em] text-[#8A8884] font-medium">
                                {col.header}
                              </div>
                            )}
                            <div className="text-[#44423E] mt-0.5 break-words">
                              {col.render(row)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop Table (Unchanged) */}
      <div className="hidden md:block rounded-[8px] border border-[#EAE8E4] bg-white overflow-hidden">
        <div className={`overflow-x-auto ${heightCls} overflow-y-auto`}>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAF9F7]">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`sticky top-0 z-10 bg-[#FAF9F7] shadow-[inset_0_-1px_0_#EAE8E4] px-4 py-3 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap ${
                      col.className || ""
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EDE8]">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    {columns.map((col) => (
                      <td key={col.key} className="px-4 py-3.5">
                        <div className="h-4 bg-[#F3F1ED] rounded animate-pulse w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-12 text-center"
                  >
                    <p className="text-[16px] font-semibold tracking-[-0.015em] text-[#171717]">
                      {emptyTitle}
                    </p>
                    <p className="text-[13px] text-[#8A8884] mt-1">
                      {emptySubtitle}
                    </p>
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr
                    key={keyField(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`text-[14px] text-[#171717] transition-all duration-150 ${
                      onRowClick
                        ? "hover:bg-[#FAF9F7] active:bg-[#F3F0EA] cursor-pointer"
                        : "hover:bg-[#FCFBF9]"
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3.5 align-middle ${
                          col.className || ""
                        }`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showPagination && (
        <div className="flex items-center justify-between mt-3.5 text-[13px] text-[#8A8884]">
          <span className="tabular-nums">
            {effectiveTotal > 0
              ? `Showing ${startNum}–${endNum} of ${effectiveTotal}`
              : "Showing 0 results"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={effectivePage <= 1}
              onClick={() => handlePageChange(effectivePage - 1)}
              className="fg-btn fg-btn-secondary h-11 w-11 md:w-8 md:h-8 flex items-center justify-center rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:border-[#D94E34]/45 hover:text-[#171717] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={effectivePage >= totalPages}
              onClick={() => handlePageChange(effectivePage + 1)}
              className="fg-btn fg-btn-secondary h-11 w-11 md:w-8 md:h-8 flex items-center justify-center rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:border-[#D94E34]/45 hover:text-[#171717] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
