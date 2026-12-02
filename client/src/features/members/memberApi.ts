import { useQuery } from "@tanstack/react-query";
import { api, orgPath } from "@/services/api";
import type { Invitation, Member, Role } from "@/types/user.types";

export const memberApi = {
  list: (orgId: string) => api.get<Member[]>(orgPath(orgId, "/members")),
  changeRole: (orgId: string, membershipId: string, role: Role) => api.patch<Member>(orgPath(orgId, `/members/${membershipId}`), { role }),
  remove: (orgId: string, membershipId: string) => api.delete(orgPath(orgId, `/members/${membershipId}`)),
  invitations: (orgId: string) => api.get<Invitation[]>(orgPath(orgId, "/invitations")),
  invite: (orgId: string, body: { email: string; role: Exclude<Role, "OWNER"> }) => api.post<Invitation>(orgPath(orgId, "/invitations"), body),
  revokeInvitation: (orgId: string, id: string) => api.delete(orgPath(orgId, `/invitations/${id}`)),
};

export const useMembers = (orgId: string) => useQuery({ queryKey: ["members", orgId], queryFn: () => memberApi.list(orgId), enabled: !!orgId, staleTime: 60_000 });
