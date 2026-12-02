import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { memberApi } from "../memberApi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/services/api";
import { ROLE_LABEL } from "@/utils/constants";
import type { Role } from "@/types/user.types";

export function InviteDialog({ open, onOpenChange, orgId, actorRole }: { open: boolean; onOpenChange: (o: boolean) => void; orgId: string; actorRole: Role }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "OWNER">>("MEMBER");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setEmail(""); setRole("MEMBER"); setError(null); } }, [open]);
  // Admins can invite up to ADMIN; the API refuses OWNER invites, so it is never offered.
  const roles: Exclude<Role, "OWNER">[] = actorRole === "OWNER" || actorRole === "ADMIN" ? ["ADMIN", "MEMBER", "VIEWER"] : [];

  const invite = useMutation({
    mutationFn: () => memberApi.invite(orgId, { email: email.trim(), role }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["invitations", orgId] }); toast.success(`Invitation sent to ${email.trim()}`); onOpenChange(false); },
    onError: (e) => setError(getErrorMessage(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); invite.mutate(); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Invite a teammate</DialogTitle><DialogDescription>They’ll get an email with a link that’s valid for 7 days and only works for that address.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <Field label="Email"><Input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" /></Field>
          <Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value as Exclude<Role, "OWNER">)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={invite.isPending}>Send invitation</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
