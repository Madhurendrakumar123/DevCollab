import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { AuthSession } from "@/types/user.types";

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || "/api";

// Access token lives in memory only. The refresh token is an httpOnly cookie the JS never sees.
let accessToken: string | null = null;
export const tokenStore = {
  get: () => accessToken,
  set: (t: string | null) => { accessToken = t; },
};

type SessionListener = (session: AuthSession | null) => void;
let sessionListener: SessionListener | null = null;
export const onSessionChange = (fn: SessionListener) => { sessionListener = fn; };

export const http = axios.create({ baseURL: API_BASE, withCredentials: true });

http.interceptors.request.use((config) => {
  const t = tokenStore.get();
  if (t) config.headers.set("Authorization", `Bearer ${t}`);
  return config;
});

/**
 * Refresh tokens are SINGLE-USE on the server: re-using one revokes every session
 * ("theft detection"). So all concurrent callers (React StrictMode double effects,
 * several 401s at once) must share ONE in-flight refresh request.
 */
let inflight: Promise<AuthSession | null> | null = null;
export function refreshSession(): Promise<AuthSession | null> {
  if (!inflight) {
    inflight = axios
      .post<AuthSession>(`${API_BASE}/auth/refresh`, {}, { withCredentials: true })
      .then((r) => { tokenStore.set(r.data.accessToken); sessionListener?.(r.data); return r.data; })
      .catch((err) => {
        // Only a rejected refresh token ends the session. A network error or 5xx must not sign the user out.
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status === 400 || status === 401 || status === 403) { tokenStore.set(null); sessionListener?.(null); }
        return null;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

type Retriable = InternalAxiosRequestConfig & { _retried?: boolean };

http.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const original = error.config as Retriable | undefined;
    const isAuthCall = original?.url?.startsWith("/auth/");
    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true;
      const session = await refreshSession();
      if (session) {
        original.headers.set("Authorization", `Bearer ${session.accessToken}`);
        return http(original);
      }
    }
    return Promise.reject(error);
  },
);
