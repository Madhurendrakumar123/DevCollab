import { api } from "@/services/api";
import type { AuthSession, MeResponse, User } from "@/types/user.types";

export const authApi = {
  register: (body: { name: string; email: string; password: string }) => api.post<AuthSession>("/auth/register", body),
  login: (body: { email: string; password: string }) => api.post<AuthSession>("/auth/login", body),
  logout: () => api.post<void>("/auth/logout"),
  verifyEmail: (token: string) => api.post<{ ok: boolean }>("/auth/verify-email", { token }),
  forgotPassword: (email: string) => api.post<{ ok: boolean }>("/auth/forgot-password", { email }),
  resetPassword: (token: string, password: string) => api.post<{ ok: boolean }>("/auth/reset-password", { token, password }),
  me: () => api.get<MeResponse>("/users/me"),
  updateMe: (body: { name?: string; avatarUrl?: string | null }) => api.patch<User>("/users/me", body),
};
