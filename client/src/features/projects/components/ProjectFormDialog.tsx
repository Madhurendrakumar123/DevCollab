import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { projectApi } from "../projectApi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { getErrorMessage, getErrorStatus } from "@/services/api";
import { fromDateInput } from "@/utils/date";
import { toast } from "@/components/ui/toast";
import { isValidProjectKey, PROJECT_KEY_MAX, sanitizeProjectKey, suggestProjectKey } from "../projectKey";

export function ProjectFormDialog({ open, onOpenChange, orgId }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (open) { setName(""); setKey(""); setKeyTouched(false); setDescription(""); setDeadline(""); setError(null); } }, [open]);

  const create = useMutation({
    mutationFn: () => projectApi.create(orgId, { name: name.trim(), key, description: description.trim() || null, deadline: fromDateInput(deadline) }),
    onSuccess: (p) => { qc.invalidateQueries({ queryKey: ["projects", orgId] }); qc.invalidateQueries({ queryKey: ["analytics", orgId] }); toast.success("Project created"); onOpenChange(false); navigate(`/o/${orgId}/projects/${p.id}`); },
    onError: (e) => setError(getErrorStatus(e) === 409 ? `A project with the key ${key} already exists in this organization. Choose a different key.` : getErrorMessage(e)),
  });
  const keyValid = isValidProjectKey(key);
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); if (keyValid && name.trim().length >= 2) create.mutate(); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>New project</DialogTitle><DialogDescription>Issues will be numbered with the project key, e.g. {key || "DEV"}-1.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Field label="Name"><Input required minLength={2} maxLength={80} autoFocus value={name} onChange={(e) => { setName(e.target.value); if (!keyTouched) setKey(suggestProjectKey(e.target.value)); }} placeholder="Website redesign" /></Field>
            <Field label="Key"><Input required value={key} maxLength={PROJECT_KEY_MAX} className="font-mono uppercase" aria-invalid={!!key && !keyValid} onChange={(e) => { setKeyTouched(true); setKey(sanitizeProjectKey(e.target.value)); }} placeholder="WEB" /></Field>
          </div>
          <p className={`-mt-2 text-xs ${key && !keyValid ? "text-destructive" : "text-muted-foreground"}`}>Key: 2–6 uppercase letters/digits, starting with a letter. It can’t be changed later.</p>
          <Field label="Description"><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <Field label="Deadline"><Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={create.isPending} disabled={!keyValid || name.trim().length < 2}>Create project</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
