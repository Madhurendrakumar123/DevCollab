import type { AppNotification } from "@/types/user.types";

/**
 * Where clicking a notification should go.
 * Notifications are per user (not per organization). The API sends the tenant as `organizationId` on the
 * notification (legacy rows: null) and some payloads repeat it; when neither is present we assume the
 * organization the user is looking at. `crossOrg` lets the UI say so instead of landing on a confusing "not found".
 */
export function notificationTarget(n: AppNotification, currentOrgId: string, memberOrgIds: string[] = []): { href: string | null; crossOrg: boolean } {
  const { issueId } = n.payload;
  const organizationId = n.organizationId ?? n.payload.organizationId;
  if (!issueId) return { href: null, crossOrg: false };
  const orgId = organizationId ?? currentOrgId;
  if (!orgId) return { href: null, crossOrg: false };
  // A notification for an organization the user no longer belongs to can't be opened.
  if (organizationId && memberOrgIds.length && !memberOrgIds.includes(organizationId)) return { href: null, crossOrg: true };
  return { href: `/o/${encodeURIComponent(orgId)}/issues/${encodeURIComponent(issueId)}`, crossOrg: !!organizationId && organizationId !== currentOrgId };
}
