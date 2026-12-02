/**
 * Post-login destination guard. Only absolute in-app paths are accepted, and never the public-only
 * pages themselves (that would bounce a signed-in user straight back out).
 */
export function safeRedirectPath(from: unknown, fallback = "/"): string {
  if (typeof from !== "string" || !from.startsWith("/")) return fallback;
  if (from.startsWith("//") || from.startsWith("/\\")) return fallback; // protocol-relative URL
  if (/^\/(login|register|forgot-password)(\/|\?|#|$)/.test(from)) return fallback;
  return from;
}
