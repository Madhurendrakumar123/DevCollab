import type { PullRequest } from "./github.types";
import type { UserRef } from "./user.types";

export type IssueStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE";
export type IssuePriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export interface Label {
  id: string;
  organizationId: string;
  name: string;
  color: string;
}

export interface Issue {
  id: string;
  organizationId: string;
  projectId: string;
  number: number;
  title: string;
  description: string | null;
  status: IssueStatus;
  priority: IssuePriority;
  position: number;
  dueDate: string | null;
  assigneeId: string | null;
  reporterId: string;
  branchName: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  assignee: UserRef | null;
  reporter: { id: string; name: string };
  labels: { issueId: string; labelId: string; label: Label }[];
  _count: { comments: number; pullRequests: number };
  // Only on GET /issues/:id
  pullRequests?: PullRequest[];
  project?: { id: string; key: string; name: string };
}

export interface IssueList {
  items: Issue[];
  total: number;
  page: number;
  limit: number;
}

export interface IssueFilterValues {
  q?: string;
  status?: IssueStatus | "";
  priority?: IssuePriority | "";
  assigneeId?: string;
  labelId?: string;
}

export interface Comment {
  id: string;
  issueId: string;
  authorId: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: UserRef;
}

export interface IssueInput {
  title: string;
  description?: string | null;
  status?: IssueStatus;
  priority?: IssuePriority;
  dueDate?: string | null;
  assigneeId?: string | null;
  labelIds?: string[];
}
