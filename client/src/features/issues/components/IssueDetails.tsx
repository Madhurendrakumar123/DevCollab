import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Pencil, Tag, Trash2, UserRound } from "lucide-react";
import { issueApi, type IssuePatch } from "../issueApi";
import { useLabels } from "../labelApi";
import { IssueModal } from "./IssueModal";
import { useMembers } from "@/features/members/memberApi";
import { CommentSection } from "@/features/comments/components/CommentSection";
import { ActivityTimeline } from "@/features/activity/components/ActivityTimeline";
import { PullRequestCard } from "@/features/github/components/PullRequestCard";
import { DevelopmentProgress } from "@/features/github/components/DevelopmentProgress";
import { BranchHelper } from "@/features/github/components/BranchHelper";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { LabelChip } from "@/components/common/Badges";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ErrorState } from "@/components/common/Feedback";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/useAuth";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import { PRIORITY_META, PRIORITY_ORDER, STATUS_META, STATUS_ORDER } from "@/utils/constants";
import { formatDate, fromDateInput, isOverdue, toDateInput } from "@/utils/date";
import { branchNameFor, issueKey } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import type { Issue, IssuePriority, IssueStatus } from "@/types/issue.types";

const Row = ({ icon: Icon, label, children }: { icon?: typeof Tag; label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[6.5rem_1fr] items-center gap-2 py-1.5 text-sm">
    <span className="flex items-center gap-1.5 text-muted-foreground">{Icon && <Icon className="h-3.5 w-3.5" />}{label}</span>
    <div className="min-w-0">{children}</div>
  </div>
);

export function IssueDetails({ orgId, issueId }: { orgId: string; issueId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { can } = useOrg();
  const { data: members = [] } = useMembers(orgId);
  const { data: labels = [] } = useLabels(orgId);
  const { data: issue, isLoading, error, refetch } = useQuery({ queryKey: ["issue", orgId, issueId], queryFn: () => issueApi.get(orgId, issueId) });

  const [title, setTitle] = useState("");
  const [editingDesc, setEditingDesc] = useState(false);
  const [desc, setDesc] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { if (issue) { setTitle(issue.title); if (!editingDesc) setDesc(issue.description ?? ""); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [issue]);

  const patch = useMutation({
    mutationFn: (body: IssuePatch) => issueApi.update(orgId, issueId, body),
    onSuccess: (updated) => {
      // PATCH returns the issue without pullRequests/project, so merge instead of replacing.
      qc.setQueryData<Issue>(["issue", orgId, issueId], (old) => (old ? { ...old, ...updated } : old));
      for (const k of ["issues", "projects", "analytics", "activity"]) qc.invalidateQueries({ queryKey: [k, orgId] });
    },
    onError: (e) => { toast.error(getErrorMessage(e)); refetch(); },
  });
  const remove = useMutation({
    mutationFn: () => issueApi.remove(orgId, issueId),
    onSuccess: () => { for (const k of ["issues", "projects", "analytics", "activity"]) qc.invalidateQueries({ queryKey: [k, orgId] }); toast.success("Issue deleted"); navigate(issue?.project ? `/o/${orgId}/projects/${issue.project.id}` : `/o/${orgId}/projects`, { replace: true }); },
    onError: (e) => toast.error(getErrorMessage(e, "Couldn’t delete the issue")),
  });

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-40 w-full" /></div>;
  if (error || !issue) return <ErrorState error={error ?? new Error("Issue not found")} onRetry={() => refetch()} />;

  const canEdit = can("MEMBER");
  const canDelete = can("ADMIN") || (canEdit && issue.reporterId === user?.id);
  const key = issueKey(issue.project?.key, issue.number);
  const suggestedBranch = issue.branchName ?? branchNameFor(issue.project?.key ?? "issue", issue.number, issue.title);
  const labelIds = issue.labels.map((l) => l.labelId);
  const overdue = isOverdue(issue.dueDate, issue.status === "DONE");

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Link to={`/o/${orgId}/projects`} className="hover:text-foreground">Projects</Link>/
        {issue.project && <><Link to={`/o/${orgId}/projects/${issue.project.id}`} className="hover:text-foreground">{issue.project.name}</Link>/</>}
        <span className="font-mono text-foreground">{key}</span>
        <span className="ml-auto flex gap-2">
          {canEdit && <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}><Pencil className="h-3.5 w-3.5" />Edit</Button>}
          {canDelete && <Button variant="outline" size="sm" className="text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 className="h-3.5 w-3.5" />Delete</Button>}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <div>
            {canEdit ? (
              <Input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => { const t = title.trim(); if (t && t !== issue.title) patch.mutate({ title: t }); else setTitle(issue.title); }} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-auto border-transparent px-2 py-1 text-2xl font-semibold shadow-none hover:border-input" aria-label="Title" maxLength={200} />
            ) : <h1 className="px-2 text-2xl font-semibold">{issue.title}</h1>}
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle>Description</CardTitle>{canEdit && !editingDesc && <Button variant="ghost" size="sm" onClick={() => setEditingDesc(true)}>Edit</Button>}</CardHeader>
            <CardContent>
              {editingDesc ? (
                <div className="space-y-2">
                  <Textarea rows={6} value={desc} onChange={(e) => setDesc(e.target.value)} autoFocus />
                  <div className="flex gap-2"><Button size="sm" loading={patch.isPending} onClick={() => patch.mutate({ description: desc.trim() || null }, { onSuccess: () => setEditingDesc(false) })}>Save</Button><Button size="sm" variant="ghost" onClick={() => { setDesc(issue.description ?? ""); setEditingDesc(false); }}>Cancel</Button></div>
                </div>
              ) : issue.description ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{issue.description}</p> : <p className="text-sm text-muted-foreground">No description yet.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Development</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <DevelopmentProgress issue={issue} />
              {(issue.pullRequests?.length ?? 0) > 0
                ? <div className="space-y-2">{issue.pullRequests!.map((pr) => <PullRequestCard key={pr.id} pr={pr} />)}</div>
                : <div className="space-y-2"><p className="text-sm text-muted-foreground">No pull requests linked yet. Start from a branch named after this issue and open a PR — it will link automatically.</p><BranchHelper branch={suggestedBranch} /></div>}
            </CardContent>
          </Card>

          <Card><CardContent className="pt-5"><CommentSection orgId={orgId} issueId={issueId} /></CardContent></Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardContent className="divide-y p-4">
              <div className="pb-2">
                <Row label="Status">
                  <Select disabled={!canEdit} value={issue.status} onChange={(e) => patch.mutate({ status: e.target.value as IssueStatus })} className="h-8">{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}</Select>
                </Row>
                <Row label="Priority">
                  <Select disabled={!canEdit} value={issue.priority} onChange={(e) => patch.mutate({ priority: e.target.value as IssuePriority })} className="h-8">{PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}</Select>
                </Row>
                <Row icon={UserRound} label="Assignee">
                  <Select disabled={!canEdit} value={issue.assigneeId ?? ""} onChange={(e) => patch.mutate({ assigneeId: e.target.value || null })} className="h-8"><option value="">Unassigned</option>{members.map((m) => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}</Select>
                </Row>
                <Row icon={CalendarDays} label="Due date">
                  <Input type="date" disabled={!canEdit} value={toDateInput(issue.dueDate)} onChange={(e) => patch.mutate({ dueDate: fromDateInput(e.target.value) })} className={cn("h-8", overdue && "border-destructive text-destructive")} />
                </Row>
              </div>
              <div className="pt-2">
                <Row icon={Tag} label="Labels">
                  <div className="flex flex-wrap items-center gap-1">
                    {issue.labels.map((l) => <LabelChip key={l.labelId} name={l.label.name} color={l.label.color} />)}
                    {canEdit && labels.length > 0 && (
                      <Popover align="left" className="w-56" trigger={({ toggle }) => <button onClick={toggle} className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted">{issue.labels.length ? "Edit" : "+ Add"}</button>}>
                        {() => (
                          <div className="max-h-60 overflow-y-auto">
                            {labels.map((l) => {
                              const on = labelIds.includes(l.id);
                              return (
                                <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                                  <input type="checkbox" checked={on} onChange={() => patch.mutate({ labelIds: on ? labelIds.filter((x) => x !== l.id) : [...labelIds, l.id] })} />
                                  <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />{l.name}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </Popover>
                    )}
                    {!issue.labels.length && !canEdit && <span className="text-muted-foreground">None</span>}
                  </div>
                </Row>
                <Row label="Reporter"><span className="flex items-center gap-2"><Avatar name={issue.reporter.name} className="h-5 w-5 text-[9px]" />{issue.reporter.name}</span></Row>
                <Row label="Created"><span className="text-muted-foreground">{formatDate(issue.createdAt)}</span></Row>
                {issue.completedAt && <Row label="Completed"><span className="text-muted-foreground">{formatDate(issue.completedAt)}</span></Row>}
              </div>
            </CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Activity</CardTitle></CardHeader><CardContent><ActivityTimeline orgId={orgId} entityType="ISSUE" entityId={issueId} limit={15} /></CardContent></Card>
        </aside>
      </div>

      <IssueModal open={editOpen} onOpenChange={setEditOpen} orgId={orgId} issue={issue} />
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={`Delete ${key}?`} description="The issue, its comments and links are permanently removed." confirmLabel="Delete issue" destructive onConfirm={() => remove.mutateAsync()} />
    </div>
  );
}
