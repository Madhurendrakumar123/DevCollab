import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/common/Feedback";
import { Button } from "@/components/ui/button";
import { useOrg } from "@/hooks/useOrg";

/** Rendered inside MainLayout for unknown /o/:orgId/* paths, so the sidebar stays available. */
export function NotFoundPage() {
  const { orgId } = useOrg();
  return (
    <EmptyState
      icon={<Compass className="h-5 w-5" />}
      title="Page not found"
      description="The page you’re looking for doesn’t exist or has moved."
      action={<Button asChild><Link to={`/o/${orgId}/dashboard`}>Back to dashboard</Link></Button>}
    />
  );
}
