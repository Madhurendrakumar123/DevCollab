import type { IssueFilterValues, IssuePriority, IssueStatus } from "@/types/issue.types";
import { PRIORITY_ORDER, STATUS_ORDER } from "@/utils/constants";

/** Query-string keys that belong to the issue filters. Other keys (e.g. `view`) are left untouched. */
export const ISSUE_FILTER_KEYS = ["q", "status", "priority", "assigneeId", "labelId"] as const;
/** Server limit for `q` (issue.validation.js). Longer values would be rejected with a 400. */
export const SEARCH_MAX = 100;
const MAX_PAGE = 10_000;

/**
 * Reads filters from the URL. Enum values are validated here because the API validates them strictly:
 * a hand-edited `?status=nope` must degrade to "no filter", not to an error page.
 */
export function parseIssueFilters(params: URLSearchParams): IssueFilterValues {
  const out: IssueFilterValues = {};
  const q = params.get("q")?.trim().slice(0, SEARCH_MAX);
  if (q) out.q = q;
  const status = params.get("status");
  if (status && (STATUS_ORDER as string[]).includes(status)) out.status = status as IssueStatus;
  const priority = params.get("priority");
  if (priority && (PRIORITY_ORDER as string[]).includes(priority)) out.priority = priority as IssuePriority;
  const assigneeId = params.get("assigneeId");
  if (assigneeId) out.assigneeId = assigneeId;
  const labelId = params.get("labelId");
  if (labelId) out.labelId = labelId;
  return out;
}

/** 1-based page from the URL; anything that is not a positive integer becomes 1. */
export function parsePage(value: string | null | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_PAGE) : 1;
}

/** Returns a copy of `base` with the filters and page written in (empty values and page 1 are omitted). */
export function withIssueFilters(base: URLSearchParams, filters: IssueFilterValues, page = 1): URLSearchParams {
  const next = new URLSearchParams(base);
  for (const key of ISSUE_FILTER_KEYS) {
    const raw = filters[key];
    const value = key === "q" ? raw?.trim().slice(0, SEARCH_MAX) : raw;
    if (value) next.set(key, value); else next.delete(key);
  }
  if (page > 1) next.set("page", String(page)); else next.delete("page");
  return next;
}

export const hasActiveFilters = (filters: IssueFilterValues): boolean => Object.values(filters).some(Boolean);
