import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Check, Minus } from "lucide-react";
import { organizationApi } from "../organizationApi";
import { removeOrganization, upsertOrganization } from "../organizationSlice";
import { LabelManager } from "../components/LabelManager";
import { GitHubConnect } from "@/features/github/components/GitHubConnect";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PageHeader } from "@/components/common/Feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useAppDispatch } from "@/app/store";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import { PERMISSION_MATRIX, ROLE_LABEL } from "@/utils/constants";
import type { Role } from "@/types/user.types";

const ROLES: Role[] = ["VIEWER", "MEMBER", "ADMIN", "OWNER"];
const TABS = [{ id: "general", label: "General" }, { id: "roles", label: "Roles & permissions" }, { id: "labels", label: "Labels" }, { id: "integrations", label: "Integrations" }];

export function SettingsPage() {
  const { orgId, org, role } = useOrg();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [tab, setTab] = useState("general");
  const [name, setName] = useState(org?.name ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { if (org) setName(org.name); }, [org]);

  const rename = useMutation({
    mutationFn: () => organizationApi.update(orgId, name.trim()),
    onSuccess: (o) => { if (org) dispatch(upsertOrganization({ ...org, name: o.name })); toast.success("Organization renamed"); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const del = useMutation({
    mutationFn: () => organizationApi.remove(orgId),
    onSuccess: () => { dispatch(removeOrganization(orgId)); toast.success("Organization deleted"); navigate("/", { replace: true }); },
    onError: (e) => toast.error(getErrorMessage(e, "Couldn’t delete the organization")),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); rename.mutate(); };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Manage your organization, roles, labels and integrations." />
      <Tabs items={TABS} value={tab} onChange={setTab} className="max-w-full overflow-x-auto" />

      {tab === "general" && (
        <>
          <Card>
            <CardHeader><CardTitle>Organization</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <Field label="Name"><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Field label="URL slug"><Input value={org?.slug ?? ""} disabled /></Field>
                <Button type="submit" loading={rename.isPending} disabled={!name.trim() || name.trim() === org?.name}>Save changes</Button>
              </form>
            </CardContent>
          </Card>
          {role === "OWNER" && (
            <Card className="border-destructive/40">
              <CardHeader><CardTitle className="text-destructive">Danger zone</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-sm font-medium">Delete organization</p><p className="text-xs text-muted-foreground">Permanently removes all projects, issues, members and data. Only owners can do this.</p></div>
                <Button variant="destructive" onClick={() => setConfirmDelete(true)}>Delete organization</Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {tab === "roles" && (
        <Card>
          <CardHeader><CardTitle>Roles & permissions</CardTitle><CardDescription>Enforced by the API on every request. Change someone’s role from the Members page.</CardDescription></CardHeader>
          <CardContent className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-4 font-medium">Permission</th>{ROLES.map((r) => <th key={r} className="px-2 py-2 text-center font-medium">{ROLE_LABEL[r]}</th>)}</tr></thead>
              <tbody>
                {PERMISSION_MATRIX.map((row) => (
                  <tr key={row.permission} className="border-b last:border-0">
                    <td className="py-2.5 pr-4">{row.permission}</td>
                    {ROLES.map((r) => <td key={r} className="px-2 py-2.5 text-center">{row.roles.includes(r) ? <Check className="mx-auto h-4 w-4 text-success" aria-label="Allowed" /> : <Minus className="mx-auto h-4 w-4 text-muted-foreground/50" aria-label="Not allowed" />}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {tab === "labels" && <Card><CardHeader><CardTitle>Labels</CardTitle><CardDescription>Shared across every project in the organization.</CardDescription></CardHeader><CardContent><LabelManager orgId={orgId} /></CardContent></Card>}
      {tab === "integrations" && <GitHubConnect />}

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={`Delete ${org?.name}?`} description="This permanently deletes the organization and everything in it. This cannot be undone." confirmLabel="Delete organization" destructive onConfirm={() => del.mutateAsync()} />
    </div>
  );
}
