import type { Role } from "./user.types";

export type ProjectStatus = "ACTIVE" | "ARCHIVED";

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  key: string;
  description: string | null;
  status: ProjectStatus;
  deadline: string | null;
  issueCounter: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectListItem extends Project {
  _count: { issues: number; members: number };
  progress: number;
  completedIssues: number;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  membershipId: string;
  membership: { id: string; userId: string; role: Role; user: { id: string; name: string; email: string } };
}
