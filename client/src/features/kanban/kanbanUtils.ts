import type { Issue, IssueStatus } from "@/types/issue.types";
import { STATUS_ORDER } from "@/utils/constants";

export type Columns = Record<IssueStatus, Issue[]>;

/** Splits issues into the four board columns, each ordered by `position`. */
export function groupByStatus(issues: Issue[]): Columns {
  const cols: Columns = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] };
  for (const i of issues) cols[i.status]?.push(i);
  for (const s of STATUS_ORDER) cols[s].sort((a, b) => a.position - b.position);
  return cols;
}

/**
 * Fractional indexing: the issue's new position is the midpoint of its new neighbours,
 * so a drag changes ONE row instead of renumbering the whole column.
 * `positions` are the target column's positions (active card excluded), ascending.
 */
export function computePosition(positions: number[], index: number): number {
  const prev = positions[index - 1];
  const next = positions[index];
  if (prev === undefined && next === undefined) return 1;
  if (prev === undefined) return next - 1;
  if (next === undefined) return prev + 1;
  return (prev + next) / 2;
}

/**
 * Resolves a dnd-kit drop into {status, position}. `overId` is either a column id
 * (a status string - dropped on empty space) or another issue's id.
 * Returns null when nothing would change.
 */
export function resolveDrop(issues: Issue[], activeId: string, overId: string): { status: IssueStatus; position: number } | null {
  const active = issues.find((i) => i.id === activeId);
  if (!active || activeId === overId) return null;

  const columns = groupByStatus(issues);
  const overColumn = STATUS_ORDER.find((s) => s === overId);
  let status: IssueStatus;
  let index: number;

  if (overColumn) {
    status = overColumn;
    index = columns[status].filter((i) => i.id !== activeId).length; // append
  } else {
    const over = issues.find((i) => i.id === overId);
    if (!over) return null;
    status = over.status;
    const original = columns[status];
    const without = original.filter((i) => i.id !== activeId);
    const overIdx = without.findIndex((i) => i.id === overId);
    const movingDownInSameColumn = status === active.status && original.findIndex((i) => i.id === activeId) < original.findIndex((i) => i.id === overId);
    index = movingDownInSameColumn ? overIdx + 1 : overIdx;
  }

  const target = columns[status].filter((i) => i.id !== activeId);
  if (status === active.status) {
    const next = [...target.slice(0, index), active, ...target.slice(index)];
    if (next.every((i, k) => i.id === columns[status][k]?.id)) return null; // dropped where it already was
  }
  return { status, position: computePosition(target.map((i) => i.position), index) };
}
