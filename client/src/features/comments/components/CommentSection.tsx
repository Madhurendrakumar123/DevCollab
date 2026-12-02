import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { commentApi } from "../commentApi";
import { decodeMentions, encodeMentions, MENTION_SPLIT, mentionUserId } from "../mentions";
import { MentionTextarea } from "./MentionTextarea";
import { useMembers } from "@/features/members/memberApi";
import { useAuth } from "@/hooks/useAuth";
import { useOrg } from "@/hooks/useOrg";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/Feedback";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/services/api";
import { formatDateTime, timeAgo } from "@/utils/date";
import type { Comment } from "@/types/issue.types";

function CommentBody({ body, names }: { body: string; names: Map<string, string> }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
      {body.split(MENTION_SPLIT).map((part, i) => {
        const id = mentionUserId(part);
        return id ? <span key={i} className="rounded bg-accent px-1 font-medium text-accent-foreground">@{names.get(id) ?? "unknown"}</span> : <span key={i}>{part}</span>;
      })}
    </p>
  );
}

export function CommentSection({ orgId, issueId }: { orgId: string; issueId: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { can } = useOrg();
  const { data: members = [], isLoading: membersLoading } = useMembers(orgId);
  const names = useMemo(() => new Map(members.map((m) => [m.userId, m.user.name])), [members]);
  const { data: comments, isLoading, error, refetch } = useQuery({ queryKey: ["comments", orgId, issueId], queryFn: () => commentApi.list(orgId, issueId) });

  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [deleting, setDeleting] = useState<Comment | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["comments", orgId, issueId] });
    qc.invalidateQueries({ queryKey: ["issue", orgId, issueId] });
    qc.invalidateQueries({ queryKey: ["activity", orgId] });
  };
  const create = useMutation({ mutationFn: () => commentApi.create(orgId, issueId, encodeMentions(draft.trim(), members)), onSuccess: () => { setDraft(""); refresh(); }, onError: (e) => toast.error(getErrorMessage(e)) });
  const update = useMutation({ mutationFn: () => commentApi.update(orgId, issueId, editing!.id, encodeMentions(editing!.text.trim(), members)), onSuccess: () => { setEditing(null); refresh(); }, onError: (e) => toast.error(getErrorMessage(e)) });
  const remove = useMutation({ mutationFn: (id: string) => commentApi.remove(orgId, issueId, id), onSuccess: refresh, onError: (e) => toast.error(getErrorMessage(e)) });

  const canComment = can("MEMBER");

  return (
    <section aria-label="Comments" className="space-y-4">
      <h3 className="text-sm font-semibold">Comments {comments ? <span className="font-normal text-muted-foreground">({comments.length})</span> : null}</h3>
      {isLoading && <Skeleton className="h-16 w-full" />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {comments && comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet. Start the conversation.</p>}
      <ul className="space-y-4">
        {comments?.map((c) => {
          const mine = c.authorId === user?.id;
          const isEditing = editing?.id === c.id;
          return (
            <li key={c.id} className="flex gap-3">
              <Avatar name={c.author.name} src={c.author.avatarUrl} className="mt-0.5 h-8 w-8" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">{c.author.name}</span>
                  <span className="text-xs text-muted-foreground" title={formatDateTime(c.createdAt)}>{timeAgo(c.createdAt)}{c.updatedAt !== c.createdAt && " · edited"}</span>
                  <span className="ml-auto flex gap-1">
                    {mine && !isEditing && <button onClick={() => setEditing({ id: c.id, text: decodeMentions(c.body, members) })} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Edit comment"><Pencil className="h-3.5 w-3.5" /></button>}
                    {(mine || can("ADMIN")) && <button onClick={() => setDeleting(c)} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive" aria-label="Delete comment"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </span>
                </div>
                {isEditing ? (
                  <div className="mt-1 space-y-2">
                    <MentionTextarea value={editing.text} onChange={(t) => setEditing({ id: c.id, text: t })} members={members} onSubmit={() => editing.text.trim() && update.mutate()} autoFocus />
                    <div className="flex gap-2"><Button size="sm" onClick={() => update.mutate()} loading={update.isPending} disabled={!editing.text.trim()}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
                  </div>
                ) : <div className="mt-1"><CommentBody body={c.body} names={names} /></div>}
              </div>
            </li>
          );
        })}
      </ul>

      {canComment ? (
        <div className="flex gap-3">
          <Avatar name={user?.name} src={user?.avatarUrl} className="mt-0.5 h-8 w-8" />
          <div className="flex-1 space-y-2">
            <MentionTextarea value={draft} onChange={setDraft} members={members} onSubmit={() => draft.trim() && !membersLoading && create.mutate()} placeholder="Leave a comment… type @ to mention a teammate" />
            <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">Ctrl/⌘ + Enter to send</span><Button size="sm" onClick={() => create.mutate()} loading={create.isPending} disabled={!draft.trim() || membersLoading}>Comment</Button></div>
          </div>
        </div>
      ) : <p className="text-sm text-muted-foreground">Viewers can read but not comment.</p>}

      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this comment?" description="This can’t be undone." confirmLabel="Delete" destructive onConfirm={() => deleting && remove.mutateAsync(deleting.id)} />
    </section>
  );
}
