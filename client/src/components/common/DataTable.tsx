import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export interface Column<T> { key: string; header: string; cell: (row: T) => ReactNode; className?: string }

export function DataTable<T>({ columns, data, rowKey, onRowClick, loading, empty }: {
  columns: Column<T>[]; data: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; loading?: boolean; empty?: ReactNode;
}) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
            {columns.map((c) => <th key={c.key} className={cn("px-4 py-2.5 font-medium", c.className)}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {loading && Array.from({ length: 5 }).map((_, i) => (
            <tr key={i} className="border-b">{columns.map((c) => <td key={c.key} className="px-4 py-3"><Skeleton className="h-4 w-full max-w-[160px]" /></td>)}</tr>
          ))}
          {!loading && data.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn("border-b last:border-0", onRowClick && "cursor-pointer hover:bg-muted/50")}
            >
              {columns.map((c) => <td key={c.key} className={cn("px-4 py-3 align-middle", c.className)}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && data.length === 0 && (empty ?? <div className="py-12 text-center text-sm text-muted-foreground">Nothing to show.</div>)}
    </div>
  );
}
