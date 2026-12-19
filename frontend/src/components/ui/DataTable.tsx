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
  maxBodyHeight = "max-h-[480px]",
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
      <div className="rounded-[8px] border border-[#ECD1C9] bg-[#FBF0ED] p-4 flex items-center gap-2.5 text-sm text-[#9E3F2B]">
        <AlertCircle className="w-4 h-4 text-[#B5503A] shrink-0" />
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
      <div className="rounded-[8px] border border-[#EAE8E4] bg-white overflow-hidden">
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
                        ? "hover:bg-[#FAF9F7] hover:shadow-[inset_3px_0_0_#B5503A] active:bg-[#F3F1ED] cursor-pointer"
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
              className="p-2 rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:border-[#C5C0B8] hover:bg-[#F5F3EF] active:scale-[0.95] transition-all duration-150 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={effectivePage >= totalPages}
              onClick={() => handlePageChange(effectivePage + 1)}
              className="p-2 rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:border-[#C5C0B8] hover:bg-[#F5F3EF] active:scale-[0.95] transition-all duration-150 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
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
