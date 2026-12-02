import type { IssuePriority, IssueStatus } from "@/types/issue.types";
import type { Role } from "@/types/user.types";

export const STATUS_ORDER: IssueStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];

export const STATUS_META: Record<IssueStatus, { label: string; dot: string; badge: string }> = {
  TODO: { label: "Todo", dot: "bg-slate-400", badge: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  IN_PROGRESS: { label: "In Progress", dot: "bg-blue-500", badge: "bg-blue-500/10 text-blue-600 dark:text-blue-300" },
  IN_REVIEW: { label: "In Review", dot: "bg-amber-500", badge: "bg-amber-500/10 text-amber-600 dark:text-amber-300" },
  DONE: { label: "Done", dot: "bg-emerald-500", badge: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300" },
};

export const PRIORITY_ORDER: IssuePriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];

export const PRIORITY_META: Record<IssuePriority, { label: string; badge: string }> = {
  URGENT: { label: "Urgent", badge: "bg-red-500/10 text-red-600 dark:text-red-300" },
  HIGH: { label: "High", badge: "bg-orange-500/10 text-orange-600 dark:text-orange-300" },
  MEDIUM: { label: "Medium", badge: "bg-sky-500/10 text-sky-600 dark:text-sky-300" },
  LOW: { label: "Low", badge: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
};

export const ROLE_RANK: Record<Role, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
export const ROLE_LABEL: Record<Role, string> = { OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" };
export const atLeast = (role: Role | undefined, min: Role) => (role ? ROLE_RANK[role] >= ROLE_RANK[min] : false);

/** Mirrors server/src/policies/organization.policy.js canAssignRole. */
export function canAssignRole(actor: Role, targetCurrent: Role, next: Role): boolean {
  if (!atLeast(actor, "ADMIN")) return false;
  if (actor === "OWNER") return true;
  return next !== "OWNER" && targetCurrent !== "OWNER" && targetCurrent !== "ADMIN";
}

export const PERMISSION_MATRIX: { permission: string; roles: Role[] }[] = [
  { permission: "View projects, issues and analytics", roles: ["VIEWER", "MEMBER", "ADMIN", "OWNER"] },
  { permission: "Create and edit issues, drag on the board", roles: ["MEMBER", "ADMIN", "OWNER"] },
  { permission: "Comment and manage labels they create", roles: ["MEMBER", "ADMIN", "OWNER"] },
  { permission: "Delete own issues", roles: ["MEMBER", "ADMIN", "OWNER"] },
  { permission: "Create / archive / delete projects", roles: ["ADMIN", "OWNER"] },
  { permission: "Delete any issue or comment", roles: ["ADMIN", "OWNER"] },
  { permission: "Invite members and change roles (below own rank)", roles: ["ADMIN", "OWNER"] },
  { permission: "Edit organization settings and labels", roles: ["ADMIN", "OWNER"] },
  { permission: "Grant the Owner role", roles: ["OWNER"] },
  { permission: "Delete the organization", roles: ["OWNER"] },
];

export const LABEL_COLORS = ["#6366f1", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#0ea5e9", "#64748b"];
export const STORAGE_KEYS = { theme: "devcollab.theme", currentOrg: "devcollab.currentOrg" };
