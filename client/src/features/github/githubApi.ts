import { api, clean, orgPath } from "@/services/api";
import type { GitHubStatus, PullRequestPage, PullRequestState, Repository } from "@/types/github.types";

export const githubApi = {
  status: (orgId: string) => api.get<GitHubStatus>(orgPath(orgId, "/github/status")),
  repositories: (orgId: string) => api.get<Repository[]>(orgPath(orgId, "/github/repositories")),
  install: (orgId: string) => api.post<{ url: string }>(orgPath(orgId, "/github/install")),
  sync: (orgId: string) => api.post<{ synced: number; removed: number }>(orgPath(orgId, "/github/sync")),
  linkRepository: (orgId: string, repoId: string, projectId: string | null) => api.patch<Repository>(orgPath(orgId, `/github/repositories/${repoId}`), { projectId }),
  pullRequests: (orgId: string, params: { state?: PullRequestState | ""; page?: number; limit?: number } = {}) =>
    api.get<PullRequestPage>(orgPath(orgId, "/github/pull-requests"), clean(params)),
  disconnect: (orgId: string, installationId: string) => api.delete(orgPath(orgId, `/github/installations/${installationId}`)),
};
