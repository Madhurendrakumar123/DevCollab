import { useQuery } from "@tanstack/react-query";
import { api, orgPath } from "@/services/api";
import type { Label } from "@/types/issue.types";

export const labelApi = {
  list: (orgId: string) => api.get<Label[]>(orgPath(orgId, "/labels")),
  create: (orgId: string, body: { name: string; color?: string }) => api.post<Label>(orgPath(orgId, "/labels"), body),
  update: (orgId: string, id: string, body: { name?: string; color?: string }) => api.patch<{ ok: boolean }>(orgPath(orgId, `/labels/${id}`), body),
  remove: (orgId: string, id: string) => api.delete(orgPath(orgId, `/labels/${id}`)),
};

export const useLabels = (orgId: string) => useQuery({ queryKey: ["labels", orgId], queryFn: () => labelApi.list(orgId), enabled: !!orgId, staleTime: 60_000 });
