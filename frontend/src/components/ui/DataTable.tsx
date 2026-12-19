import React from "react";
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
}) {
  if (error) {
    return (
      <div className="rounded-[8px] border border-[#ECD1C9] bg-[#FBF0ED] p-4 flex items-center gap-2.5 text-sm text-[#9E3F2B]">
        <AlertCircle className="w-4 h-4 text-[#B5503A] shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const showPagination =
    page !== undefined &&
    pageSize !== undefined &&
    total !== undefined &&
    onPageChange !== undefined;

  const startNum = showPagination && total! > 0 ? (page! - 1) * pageSize! + 1 : 0;
  const endNum = showPagination ? Math.min(page! * pageSize!, total!) : rows.length;
  const totalPages = showPagination ? Math.max(1, Math.ceil(total! / pageSize!)) : 1;

  return (
    <div>
      <div className="rounded-[8px] border border-[#EAE8E4] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EAE8E4] bg-[#FAF9F7]">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-2.5 text-[11px] font-medium text-[#8A8884] whitespace-nowrap ${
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
                      <td key={col.key} className="px-4 py-3">
                        <div className="h-3.5 bg-[#F3F1ED] rounded animate-pulse w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-12 text-center"
                  >
                    <p className="text-sm font-medium text-[#171717]">
                      {emptyTitle}
                    </p>
                    <p className="text-xs text-[#8A8884] mt-1">
                      {emptySubtitle}
                    </p>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={keyField(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`text-[13px] text-[#171717] transition-colors ${
                      onRowClick
                        ? "hover:bg-[#FAF9F7] cursor-pointer"
                        : "hover:bg-[#FCFBF9]"
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 align-middle ${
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
        <div className="flex items-center justify-between mt-3 text-xs text-[#8A8884]">
          <span className="tabular-nums">
            {total! > 0
              ? `Showing ${startNum}–${endNum} of ${total}`
              : "Showing 0 results"}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page! <= 1}
              onClick={() => onPageChange!(page! - 1)}
              className="p-1.5 rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:bg-[#F5F3EF] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={page! >= totalPages}
              onClick={() => onPageChange!(page! + 1)}
              className="p-1.5 rounded-[6px] border border-[#E2DFDA] bg-white text-[#57544F] hover:bg-[#F5F3EF] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
