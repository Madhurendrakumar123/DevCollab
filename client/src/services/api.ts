import type { AxiosRequestConfig } from "axios";
import { isAxiosError } from "axios";
import { http } from "@/lib/axios";

export const api = {
  get: <T>(url: string, params?: object, config?: AxiosRequestConfig) => http.get<T>(url, { ...config, params }).then((r) => r.data),
  post: <T>(url: string, body?: unknown, config?: AxiosRequestConfig) => http.post<T>(url, body, config).then((r) => r.data),
  patch: <T>(url: string, body?: unknown) => http.patch<T>(url, body).then((r) => r.data),
  delete: <T = void>(url: string) => http.delete<T>(url).then((r) => r.data),
};

/** Drops empty-string / undefined params: the API validates enums strictly, so "" would be a 400. */
export const clean = <T extends object>(params: T): Partial<T> =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v !== undefined && v !== null)) as Partial<T>;

/** Tenant-scoped path helper: orgPath("o1", "/projects") -> /organizations/o1/projects */
export const orgPath = (orgId: string, path = "") => `/organizations/${orgId}${path}`;

interface ApiErrorBody { error?: { code?: string; message?: string; details?: unknown } }

export function getErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (typeof err === "string") return err; // e.g. a rejectWithValue payload from a thunk
  if (isAxiosError<ApiErrorBody>(err)) {
    const details = err.response?.data?.error?.details;
    const msg = err.response?.data?.error?.message;
    if (Array.isArray(details) && details.length) {
      const first = details[0] as { message?: string; path?: (string | number)[] };
      if (first?.message) return `${first.path?.length ? first.path.join(".") + ": " : ""}${first.message}`;
    }
    if (msg) return msg;
    if (!err.response) return "Cannot reach the server. Is the API running?";
  }
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") return (err as { message: string }).message;
  return fallback;
}

export function getErrorStatus(err: unknown): number | undefined {
  return isAxiosError(err) ? err.response?.status : undefined;
}
