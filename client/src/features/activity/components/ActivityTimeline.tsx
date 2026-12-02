import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { activityApi } from "../activityApi";
import { useMembers } from "@/features/members/memberApi";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo, formatDateTime } from "@/utils/date";
import { describeActivity } from "@/utils/formatters";

export function ActivityTimeline({ orgId, entityType, entityId, limit = 20, linkIssues = false }: { orgId: string; entityType?: string; entityId?: string; limit?: number; linkIssues?: boolean }) {
  const { data, isLoading } = useQuery({ queryKey: ["activity", orgId, entityType, entityId, limit], queryFn: () => activityApi.list(orgId, { entityType, entityId, limit }) });
  const { data: members } = useMembers(orgId);
  const names = useMemo(() => new Map((members ?? []).map((m) => [m.userId, m.user.name])), [members]);
  const nameOf = (id: unknown) => names.get(String(id)) ?? "someone";

  if (isLoading) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>;
  if (!data?.length) return <p className="py-6 text-center text-sm text-muted-foreground">No activity yet.</p>;

  return (
    <ol className="relative space-y-4 before:absolute before:left-[13px] before:top-2 before:h-[calc(100%-1rem)] before:w-px before:bg-border">
      {data.map((a) => {
        const text = describeActivity(a, nameOf);
        const actorName = a.actor?.name ?? (a.metadata?.via === "github" ? "GitHub" : "Someone");
        const clickable = linkIssues && a.entityType === "ISSUE" && a.action !== "DELETED";
        return (
          <li key={a.id} className="relative flex gap-3">
            <Avatar name={actorName} src={a.actor?.avatarUrl} className="relative z-10 h-7 w-7 ring-4 ring-background" />
            <div className="min-w-0 flex-1 pt-0.5 text-sm">
              <span className="font-medium">{actorName}</span>{" "}
              {clickable ? <Link to={`/o/${orgId}/issues/${a.entityId}`} className="hover:underline">{text}</Link> : <span>{text}</span>}
              <div className="text-xs text-muted-foreground" title={formatDateTime(a.createdAt)}>{timeAgo(a.createdAt)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
