import type { ActivityItem, AppNotification } from "@/types/user.types";
import { STATUS_META } from "./constants";
import type { IssueStatus } from "@/types/issue.types";

export const initials = (name = "?") =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/** Suggested git branch for an issue, e.g. feat/dev-12-add-oauth-login. */
export const branchNameFor = (key: string, number: number, title: string) =>
  `feat/${key.toLowerCase()}-${number}-${slugify(title)}`.replace(/-+$/, "");

export const issueKey = (projectKey: string | undefined, number: number) => (projectKey ? `${projectKey}-${number}` : `#${number}`);

export const pluralize = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const statusLabel = (s: unknown) => STATUS_META[s as IssueStatus]?.label ?? String(s);

/** Turns an Activity row into a sentence fragment (without the actor name). */
export function describeActivity(a: ActivityItem, nameOf: (userId: unknown) => string): string {
  const m = (a.metadata ?? {}) as Record<string, unknown>;
  const thing = a.entityType === "PROJECT" ? "project" : "issue";
  const title = typeof m.title === "string" ? ` “${m.title}”` : typeof m.name === "string" ? ` “${m.name}”` : "";
  switch (a.action) {
    case "CREATED": return `created ${thing}${title}`;
    case "COMPLETED": return `completed this ${thing}`;
    case "STATUS_CHANGED": return `moved from ${statusLabel(m.from)} to ${statusLabel(m.to)}`;
    case "ASSIGNED": return m.to ? `assigned this to ${nameOf(m.to)}` : "unassigned this issue";
    case "COMMENTED": return "commented";
    case "DELETED": return `deleted ${thing}`;
    case "PR_LINKED": return `linked pull request #${m.prNumber ?? "?"}${typeof m.prTitle === "string" ? ` “${m.prTitle}”` : ""}`;
    case "BRANCH_CREATED": return `pushed branch ${typeof m.branch === "string" ? m.branch : ""}`.trim();
    case "COMMITS_PUSHED": {
      const n = typeof m.count === "number" ? m.count : 1;
      return `pushed ${n} commit${n === 1 ? "" : "s"}${typeof m.headMessage === "string" ? `: “${m.headMessage}”` : ""}`;
    }
    case "GITHUB_DISCONNECTED": return "disconnected GitHub";
    case "GITHUB_CONNECTED": return `connected GitHub${typeof m.account === "string" ? ` (${m.account})` : ""}`;
    case "UPDATED": {
      const fields = Array.isArray(m.fields) ? (m.fields as string[]).join(", ") : "";
      return fields ? `updated ${fields}` : `updated ${thing}`;
    }
    default: return a.action.toLowerCase().replace(/_/g, " ");
  }
}

export function describeNotification(n: AppNotification): string {
  const title = n.payload.title ? `“${n.payload.title}”` : "an issue";
  switch (n.type) {
    case "ISSUE_ASSIGNED": return `You were assigned ${title}`;
    case "MENTION": return `You were mentioned in ${title}`;
    case "COMMENT": return `New comment on ${title}`;
    case "PR_MERGED": return `A pull request was merged for ${title}`;
    default: return n.type.toLowerCase().replace(/_/g, " ");
  }
}
