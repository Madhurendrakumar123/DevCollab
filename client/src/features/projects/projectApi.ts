import { api, orgPath } from "@/services/api";
import type { Project, ProjectListItem, ProjectMember } from "@/types/project.types";

export interface ProjectInput { name: string; key: string; description?: string | null; deadline?: string | null }
export type ProjectPatch = Partial<Pick<ProjectInput, "name" | "description" | "deadline"> & { status: "ACTIVE" | "ARCHIVED" }>;

export const projectApi = {
  list: (orgId: string) => api.get<ProjectListItem[]>(orgPath(orgId, "/projects")),
  get: (orgId: string, id: string) => api.get<Project>(orgPath(orgId, `/projects/${id}`)),
  create: (orgId: string, body: ProjectInput) => api.post<Project>(orgPath(orgId, "/projects"), body),
  update: (orgId: string, id: string, body: ProjectPatch) => api.patch<Project>(orgPath(orgId, `/projects/${id}`), body),
  remove: (orgId: string, id: string) => api.delete(orgPath(orgId, `/projects/${id}`)),
  members: (orgId: string, id: string) => api.get<ProjectMember[]>(orgPath(orgId, `/projects/${id}/members`)),
  addMember: (orgId: string, id: string, membershipId: string) => api.post<ProjectMember>(orgPath(orgId, `/projects/${id}/members`), { membershipId }),
  removeMember: (orgId: string, id: string, membershipId: string) => api.delete(orgPath(orgId, `/projects/${id}/members/${membershipId}`)),
};
