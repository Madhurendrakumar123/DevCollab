import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { organizationApi } from "../organizationApi";
import { useAppDispatch, useAppSelector } from "@/app/store";
import { loadMe } from "@/features/auth/authSlice";
import { setCurrentOrg } from "../organizationSlice";
import { AuthCard, FormError } from "@/features/auth/components/AuthCard";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { getErrorMessage } from "@/services/api";

export function CreateOrganizationPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const hasOrgs = useAppSelector((s) => s.organization.organizations.length > 0);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const org = await organizationApi.create(name.trim());
      await dispatch(loadMe()).unwrap(); // refreshes the org list + our role (OWNER) in it
      dispatch(setCurrentOrg(org.id));
      navigate(`/o/${org.id}/dashboard`, { replace: true });
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return (
    <AuthCard
      title={hasOrgs ? "Create another organization" : "Create your organization"}
      subtitle="An organization is your team’s private workspace: projects, issues and members live inside it."
      footer={hasOrgs ? <Link to="/" className="font-medium text-primary hover:underline">Cancel</Link> : <>Got an invite link? Open it from your email.</>}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <FormError message={error} />
        <Field label="Organization name"><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Engineering" autoFocus /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={name.trim().length < 2}>Create organization</Button>
      </form>
    </AuthCard>
  );
}
