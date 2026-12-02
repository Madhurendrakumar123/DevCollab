import { api } from "@/services/api";
import type { AppNotification } from "@/types/user.types";

export const notificationApi = {
  list: (params: { unread?: boolean; limit?: number } = {}) =>
    api.get<{ items: AppNotification[]; unread: number }>("/notifications", { limit: params.limit ?? 20, ...(params.unread ? { unread: "true" } : {}) }),
  markRead: (id: string) => api.post<{ ok: boolean }>(`/notifications/${id}/read`),
  markAllRead: () => api.post<{ ok: boolean }>("/notifications/read-all"),
};
