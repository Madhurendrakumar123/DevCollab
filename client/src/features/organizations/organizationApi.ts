import { api, orgPath } from "@/services/api";
import type { Organization } from "@/types/user.types";

export const organizationApi = {
  create: (name: string) => api.post<Organization>("/organizations", { name }),
  get: (orgId: string) => api.get<Organization>(orgPath(orgId)),
  update: (orgId: string, name: string) => api.patch<Organization>(orgPath(orgId), { name }),
  remove: (orgId: string) => api.delete(orgPath(orgId)),
  acceptInvite: (token: string) => api.post<{ organizationId: string }>("/invitations/accept", { token }),
};
