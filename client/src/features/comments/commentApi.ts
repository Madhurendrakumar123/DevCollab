import { api, orgPath } from "@/services/api";
import type { Comment } from "@/types/issue.types";

const base = (orgId: string, issueId: string) => orgPath(orgId, `/issues/${issueId}/comments`);
export const commentApi = {
  list: (orgId: string, issueId: string) => api.get<Comment[]>(base(orgId, issueId)),
  create: (orgId: string, issueId: string, body: string) => api.post<Comment>(base(orgId, issueId), { body }),
  update: (orgId: string, issueId: string, id: string, body: string) => api.patch<Comment>(`${base(orgId, issueId)}/${id}`, { body }),
  remove: (orgId: string, issueId: string, id: string) => api.delete(`${base(orgId, issueId)}/${id}`),
};
