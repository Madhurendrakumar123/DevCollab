import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { MailOpen } from "lucide-react";
import { organizationApi } from "../organizationApi";
import { useAppDispatch } from "@/app/store";
import { loadMe } from "@/features/auth/authSlice";
import { setCurrentOrg } from "../organizationSlice";
import { AuthCard, FormError } from "@/features/auth/components/AuthCard";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/services/api";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/useAuth";

export function AcceptInvitePage() {
  const token = useSearchParams()[0].get("token");
  const { user } = useAuth();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function accept() {
    if (!token) return;
    setError(null); setBusy(true);
    try {
      const { organizationId } = await organizationApi.acceptInvite(token);
      await dispatch(loadMe()).unwrap();
      dispatch(setCurrentOrg(organizationId));
      toast.success("You’ve joined the organization");
      navigate(`/o/${organizationId}/dashboard`, { replace: true });
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  }

  if (!token) return <AuthCard title="Invalid invitation" subtitle="This link is missing its token."><Link to="/" className="text-primary hover:underline">Go home</Link></AuthCard>;
  return (
    <AuthCard title="You’ve been invited" subtitle={`Signed in as ${user?.email}. Invitations only work for the email address they were sent to.`}>
      <div className="space-y-4">
        <FormError message={error} />
        <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-4 text-sm"><MailOpen className="h-5 w-5 text-primary" />Accept to join the organization and start collaborating.</div>
        <Button size="lg" className="w-full" onClick={accept} loading={busy}>Accept invitation</Button>
        <Button asChild variant="ghost" className="w-full"><Link to="/">Not now</Link></Button>
      </div>
    </AuthCard>
  );
}
