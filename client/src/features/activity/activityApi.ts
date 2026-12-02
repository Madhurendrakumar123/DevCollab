import { api, clean, orgPath } from "@/services/api";
import type { ActivityItem } from "@/types/user.types";

export const activityApi = {
  list: (orgId: string, params: { entityType?: string; entityId?: string; page?: number; limit?: number } = {}) =>
    api.get<ActivityItem[]>(orgPath(orgId, "/activity"), clean(params)),
};
