import { api, clean, orgPath } from "@/services/api";
import type { Issue, IssueFilterValues, IssueInput, IssueList } from "@/types/issue.types";

export type IssuePatch = Partial<IssueInput> & { position?: number };
type ListParams = IssueFilterValues & { page?: number; limit?: number };

export const issueApi = {
  listForProject: (orgId: string, projectId: string, params: ListParams = {}) =>
    api.get<IssueList>(orgPath(orgId, `/projects/${projectId}/issues`), clean(params)),
  listForOrg: (orgId: string, params: ListParams = {}) => api.get<IssueList>(orgPath(orgId, "/issues"), clean(params)),
  get: (orgId: string, issueId: string) => api.get<Issue>(orgPath(orgId, `/issues/${issueId}`)),
  create: (orgId: string, projectId: string, body: IssueInput) => api.post<Issue & { key: string }>(orgPath(orgId, `/projects/${projectId}/issues`), body),
  update: (orgId: string, issueId: string, body: IssuePatch) => api.patch<Issue>(orgPath(orgId, `/issues/${issueId}`), body),
  remove: (orgId: string, issueId: string) => api.delete(orgPath(orgId, `/issues/${issueId}`)),
};
