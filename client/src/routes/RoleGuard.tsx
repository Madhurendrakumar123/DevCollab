import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { useOrg } from "@/hooks/useOrg";
import type { Role } from "@/types/user.types";
import { EmptyState } from "@/components/common/Feedback";

/** UI-level gate. It only hides things: the server is the real authority on every request. */
export function RoleGuard({ min, children, fallback }: { min: Role; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useOrg();
  if (can(min)) return <>{children}</>;
  return <>{fallback ?? <EmptyState icon={<ShieldAlert className="h-5 w-5" />} title="You don’t have access to this page" description="Ask an organization admin if you need it." />}</>;
}
