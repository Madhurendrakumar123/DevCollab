import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { FullPageSpinner } from "@/components/common/LoadingSpinner";
import { safeRedirectPath } from "@/features/auth/redirect";

/** Requires a session. Remembers where the user was heading so login can send them back (e.g. invite links). */
export function ProtectedRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/**
 * For /login, /register ...: bounce signed-in users away.
 * Signing in flips `isAuthenticated` BEFORE the login page's own navigate() runs, so this route must send the
 * user to the remembered destination (`state.from`, set by ProtectedRoute) or deep links such as invites are lost.
 */
export function PublicOnlyRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  if (isLoading) return <FullPageSpinner />;
  if (isAuthenticated) return <Navigate to={safeRedirectPath(from)} replace />;
  return <Outlet />;
}
