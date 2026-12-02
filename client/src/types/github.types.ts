export type PullRequestState = "OPEN" | "CLOSED" | "MERGED";

export interface PullRequest {
  id: string;
  repositoryId: string;
  issueId: string | null;
  number: number;
  title: string;
  state: PullRequestState;
  isDraft?: boolean;
  authorLogin?: string | null;
  branchName: string | null;
  url: string;
  mergedAt: string | null;
  createdAt: string;
  updatedAt: string;
  repository?: { fullName: string };
}

/** Row of GET /github/pull-requests: a PR plus the issue it is linked to. */
export interface PullRequestListItem extends PullRequest {
  repository: { fullName: string };
  issue: { id: string; number: number; title: string; project: { key: string } } | null;
}

export interface PullRequestPage {
  items: PullRequestListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface Repository {
  id: string;
  organizationId: string;
  projectId: string | null;
  githubId: string;
  fullName: string;
  installationId: string | null;
  isPrivate: boolean;
  createdAt: string;
  _count: { pullRequests: number };
  project: { id: string; key: string; name: string } | null;
}

export interface GitHubInstallation {
  id: string;
  githubInstallationId: string;
  accountLogin: string;
  accountType: string;
  createdAt: string;
}

export interface GitHubStatus {
  configured: boolean;
  implemented: boolean;
  oauthConfigured: boolean;
  installations: GitHubInstallation[];
}
