export type Role = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  emailVerified: boolean;
  createdAt?: string;
}

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  role: Role;
}

export interface MeResponse extends User {
  organizations: OrgSummary[];
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface UserRef {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface Member {
  id: string; // membership id
  userId: string;
  organizationId: string;
  role: Role;
  createdAt: string;
  user: { id: string; name: string; email: string; avatarUrl?: string | null };
}

export interface Invitation {
  id: string;
  email: string;
  role: Exclude<Role, "OWNER">;
  expiresAt: string;
  createdAt: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  role: Role;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  type: "ISSUE_ASSIGNED" | "MENTION" | "COMMENT" | string;
  // The API sends the tenant as `organizationId` on the notification row (null on legacy rows); some payloads repeat it.
  organizationId?: string | null;
  payload: { issueId?: string; organizationId?: string; title?: string; key?: string; commentId?: string; by?: string };
  readAt: string | null;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  actorId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: UserRef | null;
}
