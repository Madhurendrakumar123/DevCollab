import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { issueApi } from "../issueApi";
import { useLabels } from "../labelApi";
import { useMembers } from "@/features/members/memberApi";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/services/api";
import { fromDateInput, toDateInput } from "@/utils/date";
import { PRIORITY_META, PRIORITY_ORDER, STATUS_META, STATUS_ORDER } from "@/utils/constants";
import { cn } from "@/lib/utils";
import type { Issue, IssuePriority, IssueStatus } from "@/types/issue.types";

interface Form { title: string; description: string; status: IssueStatus; priority: IssuePriority; dueDate: string; assigneeId: string; labelIds: string[] }
const blank = (status: IssueStatus = "TODO"): Form => ({ title: "", description: "", status, priority: "MEDIUM", dueDate: "", assigneeId: "", labelIds: [] });

/** Create (pass projectId) or edit (pass issue) an issue. */
export function IssueModal({ open, onOpenChange, orgId, projectId, issue, defaultStatus }: {
  open: boolean; onOpenChange: (o: boolean) => void; orgId: string; projectId?: string; issue?: Issue; defaultStatus?: IssueStatus;
}) {
  const qc = useQueryClient();
  const { data: members = [] } = useMembers(orgId);
  const { data: labels = [] } = useLabels(orgId);
  const [form, setForm] = useState<Form>(blank(defaultStatus));
  const [error, setError] = useState<string | null>(null);

  // Initialise only when the dialog opens. Depending on `issue` would wipe what the user is typing whenever a
  // real-time update refetches the issue while the dialog is open.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(issue ? {
      title: issue.title, description: issue.description ?? "", status: issue.status, priority: issue.priority,
      dueDate: toDateInput(issue.dueDate), assigneeId: issue.assigneeId ?? "", labelIds: issue.labels.map((l) => l.labelId),
    } : blank(defaultStatus));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title.trim(), description: form.description.trim() || null, status: form.status, priority: form.priority,
        dueDate: fromDateInput(form.dueDate), assigneeId: form.assigneeId || null, labelIds: form.labelIds,
      };
      return issue ? issueApi.update(orgId, issue.id, body) : issueApi.create(orgId, projectId!, body);
    },
    onSuccess: () => {
      for (const k of ["issues", "issue", "projects", "analytics", "activity"]) qc.invalidateQueries({ queryKey: [k, orgId] });
      toast.success(issue ? "Issue updated" : "Issue created");
      onOpenChange(false);
    },
    onError: (e) => setError(getErrorMessage(e)),
  });

  const toggleLabel = (id: string) => setForm((f) => ({ ...f, labelIds: f.labelIds.includes(id) ? f.labelIds.filter((x) => x !== id) : [...f.labelIds, id] }));
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); save.mutate(); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>{issue ? "Edit issue" : "New issue"}</DialogTitle><DialogDescription>{issue ? "Update the details of this issue." : "Describe the work. You can link a branch and PR later."}</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <Field label="Title"><Input autoFocus required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Add OAuth login with GitHub" /></Field>
          <Field label="Description"><Textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What needs to happen? Acceptance criteria, links…" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Status"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as IssueStatus })}>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}</Select></Field>
            <Field label="Priority"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as IssuePriority })}>{PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}</Select></Field>
            <Field label="Assignee"><Select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}><option value="">Unassigned</option>{members.map((m) => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}</Select></Field>
            <Field label="Due date"><Input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          </div>
          {labels.length > 0 && (
            <Field label="Labels">
              <div className="flex flex-wrap gap-1.5">
                {labels.map((l) => {
                  const on = form.labelIds.includes(l.id);
                  return <button type="button" key={l.id} onClick={() => toggleLabel(l.id)} aria-pressed={on} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors", on ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}><span className="h-2 w-2 rounded-full" style={{ background: l.color }} />{l.name}</button>;
                })}
              </div>
            </Field>
          )}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={save.isPending}>{issue ? "Save changes" : "Create issue"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
