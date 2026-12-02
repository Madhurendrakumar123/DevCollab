import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, MailPlus, UserMinus, X } from "lucide-react";
import { memberApi, useMembers } from "../memberApi";
import { InviteDialog } from "../components/InviteDialog";
import { DataTable, type Column } from "@/components/common/DataTable";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ErrorState, PageHeader } from "@/components/common/Feedback";
import { RoleBadge } from "@/components/common/Badges";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useAppDispatch } from "@/app/store";
import { loadMe } from "@/features/auth/authSlice";
import { useAuth } from "@/hooks/useAuth";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import { canAssignRole, ROLE_LABEL } from "@/utils/constants";
import { formatDate, timeAgo } from "@/utils/date";
import type { Member, Role } from "@/types/user.types";

const ALL_ROLES: Role[] = ["OWNER", "ADMIN", "MEMBER", "VIEWER"];

export function MembersPage() {
  const { orgId, role: myRole, can } = useOrg();
  const { user } = useAuth();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const qc = useQueryClient();
  const { data: members = [], isLoading, error, refetch } = useMembers(orgId);
  const invitations = useQuery({ queryKey: ["invitations", orgId], queryFn: () => memberApi.invitations(orgId), enabled: can("ADMIN") });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);

  const changeRole = useMutation({
    mutationFn: (v: { id: string; role: Role }) => memberApi.changeRole(orgId, v.id, v.role),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["members", orgId] }); toast.success("Role updated"); dispatch(loadMe()); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (m: Member) => memberApi.remove(orgId, m.id),
    onSuccess: async (_d, m) => {
      qc.invalidateQueries({ queryKey: ["members", orgId] });
      if (m.userId === user?.id) { await dispatch(loadMe()); navigate("/", { replace: true }); toast.success("You left the organization"); } else toast.success("Member removed");
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => memberApi.revokeInvitation(orgId, id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["invitations", orgId] }); toast.success("Invitation revoked"); }, onError: (e) => toast.error(getErrorMessage(e)),
  });

  // Mirrors the server's canAssignRole so we only offer actions that will succeed.
  const columns: Column<Member>[] = [
    { key: "name", header: "Member", cell: (m) => <div className="flex items-center gap-3"><Avatar name={m.user.name} src={m.user.avatarUrl} className="h-8 w-8" /><div className="min-w-0"><p className="truncate font-medium">{m.user.name}{m.userId === user?.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}</p><p className="truncate text-xs text-muted-foreground">{m.user.email}</p></div></div> },
    {
      key: "role", header: "Role", cell: (m) => {
        const options = ALL_ROLES.filter((r) => r === m.role || canAssignRole(myRole, m.role, r));
        if (options.length <= 1 || m.userId === user?.id && myRole !== "OWNER") return <RoleBadge role={m.role} />;
        return <Select className="h-8 w-32" value={m.role} onChange={(e) => changeRole.mutate({ id: m.id, role: e.target.value as Role })} aria-label={`Role for ${m.user.name}`}>{options.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>;
      },
    },
    { key: "joined", header: "Joined", className: "hidden sm:table-cell", cell: (m) => <span className="text-muted-foreground">{formatDate(m.createdAt)}</span> },
    {
      key: "actions", header: "", className: "w-12 text-right", cell: (m) => {
        const self = m.userId === user?.id;
        if (!self && !canAssignRole(myRole, m.role, m.role)) return null;
        return <Button variant="ghost" size="icon" onClick={() => setRemoving(m)} aria-label={self ? "Leave organization" : `Remove ${m.user.name}`}>{self ? <LogOut className="h-4 w-4" /> : <UserMinus className="h-4 w-4" />}</Button>;
      },
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Members" description={`${members.length} ${members.length === 1 ? "person" : "people"} in this organization.`} actions={can("ADMIN") && <Button onClick={() => setInviteOpen(true)}><MailPlus className="h-4 w-4" />Invite member</Button>} />
      {error ? <ErrorState error={error} onRetry={() => refetch()} /> : <Card><DataTable columns={columns} data={members} rowKey={(m) => m.id} loading={isLoading} /></Card>}

      {can("ADMIN") && (
        <Card>
          <CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader>
          <CardContent>
            {invitations.isLoading ? <Skeleton className="h-10 w-full" /> : invitations.isError ? <ErrorState error={invitations.error} onRetry={() => invitations.refetch()} /> : !invitations.data?.length ? <p className="py-4 text-center text-sm text-muted-foreground">No pending invitations.</p> : (
              <ul className="divide-y">
                {invitations.data.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">{i.email}</span><RoleBadge role={i.role} />
                    <span className="hidden text-xs text-muted-foreground sm:inline">sent {timeAgo(i.createdAt)} · expires {formatDate(i.expiresAt)}</span>
                    <Button variant="ghost" size="icon" onClick={() => revoke.mutate(i.id)} aria-label={`Revoke invitation for ${i.email}`}><X className="h-4 w-4" /></Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} orgId={orgId} actorRole={myRole} />
      <ConfirmDialog
        open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} destructive
        title={removing?.userId === user?.id ? "Leave this organization?" : `Remove ${removing?.user.name}?`}
        description={removing?.userId === user?.id ? "You’ll lose access to its projects and issues." : "They’ll lose access immediately. Their past activity stays."}
        confirmLabel={removing?.userId === user?.id ? "Leave" : "Remove"}
        onConfirm={() => removing && remove.mutateAsync(removing)}
      />
    </div>
  );
}
