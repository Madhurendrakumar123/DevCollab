import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2, UserPlus } from "lucide-react";
import { projectApi } from "../projectApi";
import { useMembers } from "@/features/members/memberApi";
import { ErrorState, PageHeader } from "@/components/common/Feedback";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { RoleBadge } from "@/components/common/Badges";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import { fromDateInput, toDateInput } from "@/utils/date";

export function ProjectSettingsPage() {
  const { projectId = "" } = useParams();
  const { orgId } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ["project", orgId, projectId], queryFn: () => projectApi.get(orgId, projectId) });
  const projectMembers = useQuery({ queryKey: ["project-members", orgId, projectId], queryFn: () => projectApi.members(orgId, projectId) });
  const { data: orgMembers = [] } = useMembers(orgId);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [toAdd, setToAdd] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { if (project.data) { setName(project.data.name); setDescription(project.data.description ?? ""); setDeadline(toDateInput(project.data.deadline)); } }, [project.data]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ["project", orgId, projectId] }); qc.invalidateQueries({ queryKey: ["projects", orgId] }); };
  const save = useMutation({
    mutationFn: (body: Parameters<typeof projectApi.update>[2]) => projectApi.update(orgId, projectId, body),
    onSuccess: () => { refresh(); toast.success("Project updated"); }, onError: (e) => toast.error(getErrorMessage(e)),
  });
  const addMember = useMutation({
    mutationFn: () => projectApi.addMember(orgId, projectId, toAdd),
    onSuccess: () => { setToAdd(""); qc.invalidateQueries({ queryKey: ["project-members", orgId, projectId] }); refresh(); toast.success("Member added"); }, onError: (e) => toast.error(getErrorMessage(e)),
  });
  const removeMember = useMutation({
    mutationFn: (membershipId: string) => projectApi.removeMember(orgId, projectId, membershipId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["project-members", orgId, projectId] }); refresh(); }, onError: (e) => toast.error(getErrorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => projectApi.remove(orgId, projectId),
    onSuccess: () => { for (const k of ["projects", "issues", "analytics"]) qc.invalidateQueries({ queryKey: [k, orgId] }); toast.success("Project deleted"); navigate(`/o/${orgId}/projects`, { replace: true }); },
    onError: (e) => toast.error(getErrorMessage(e, "Couldn’t delete the project")),
  });

  if (project.isLoading) return <LoadingSpinner />;
  if (project.error || !project.data) return <ErrorState error={project.error} onRetry={() => project.refetch()} />;
  const p = project.data;
  const inProject = new Set((projectMembers.data ?? []).map((m) => m.membershipId));
  const candidates = orgMembers.filter((m) => !inProject.has(m.id));
  const archived = p.status === "ARCHIVED";
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate({ name: name.trim(), description: description.trim() || null, deadline: fromDateInput(deadline) }); };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to={`/o/${orgId}/projects/${projectId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Back to {p.name}</Link>
      <PageHeader title="Project settings" description={`Key ${p.key} · issue numbering and the key can’t be changed.`} />

      <Card>
        <CardHeader><CardTitle>General</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Name"><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Description"><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
            <Field label="Deadline"><Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="max-w-48" /></Field>
            <Button type="submit" loading={save.isPending}>Save changes</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Project members</CardTitle><CardDescription>People working on this project. Everyone in the organization can still view it.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Select value={toAdd} onChange={(e) => setToAdd(e.target.value)} aria-label="Add member"><option value="">Select a teammate…</option>{candidates.map((m) => <option key={m.id} value={m.id}>{m.user.name} ({m.user.email})</option>)}</Select>
            <Button onClick={() => addMember.mutate()} disabled={!toAdd} loading={addMember.isPending}><UserPlus className="h-4 w-4" />Add</Button>
          </div>
          <ul className="divide-y rounded-lg border">
            {projectMembers.data?.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No members added yet.</li>}
            {projectMembers.data?.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar name={m.membership.user.name} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.membership.user.name}</p><p className="truncate text-xs text-muted-foreground">{m.membership.user.email}</p></div>
                <RoleBadge role={m.membership.role} />
                <Button variant="ghost" size="icon" onClick={() => removeMember.mutate(m.membershipId)} aria-label={`Remove ${m.membership.user.name}`}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader><CardTitle className="text-destructive">Danger zone</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm font-medium">{archived ? "Unarchive project" : "Archive project"}</p><p className="text-xs text-muted-foreground">{archived ? "Bring it back to the active projects list." : "Hide it from the default projects list. Nothing is deleted."}</p></div>
          <Button variant="outline" onClick={() => save.mutate({ status: archived ? "ACTIVE" : "ARCHIVED" })} loading={save.isPending}>{archived ? "Unarchive" : "Archive"}</Button>
          <div className="w-full border-t" />
          <div><p className="text-sm font-medium">Delete project</p><p className="text-xs text-muted-foreground">Permanently deletes the project and all of its issues.</p></div>
          <Button variant="destructive" onClick={() => setConfirmDelete(true)}>Delete project</Button>
        </CardContent>
      </Card>
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={`Delete ${p.name}?`} description="All issues, comments and links in this project will be permanently removed." confirmLabel="Delete project" destructive onConfirm={() => remove.mutateAsync()} />
    </div>
  );
}
