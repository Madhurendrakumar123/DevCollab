import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AtSign, Bell, CheckCheck, GitPullRequest, MessageSquare, UserPlus } from "lucide-react";
import { notificationApi } from "../notificationApi";
import { notificationTarget } from "../notificationLink";
import { Popover } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { timeAgo } from "@/utils/date";
import { describeNotification } from "@/utils/formatters";
import { useOrg } from "@/hooks/useOrg";
import { useAppSelector } from "@/app/store";
import { getErrorMessage } from "@/services/api";
import { cn } from "@/lib/utils";

const ICONS: Record<string, typeof Bell> = { ISSUE_ASSIGNED: UserPlus, MENTION: AtSign, COMMENT: MessageSquare, PR_MERGED: GitPullRequest };

export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { orgId } = useOrg();
  const memberOrgIds = useAppSelector((s) => s.organization.organizations.map((o) => o.id));
  // The API persists notifications but does not push them yet, so poll (and the socket hook also invalidates this key).
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["notifications"], queryFn: () => notificationApi.list(), refetchInterval: 30_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const markRead = useMutation({ mutationFn: notificationApi.markRead, onSuccess: refresh, onError: (e) => toast.error(getErrorMessage(e)) });
  const markAll = useMutation({ mutationFn: notificationApi.markAllRead, onSuccess: refresh, onError: (e) => toast.error(getErrorMessage(e)) });
  const unread = data?.unread ?? 0;

  return (
    <Popover className="w-80" trigger={({ toggle }) => (
      <Button variant="ghost" size="icon" onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} className="relative">
        <Bell className="h-4 w-4" />
        {unread > 0 && <span data-testid="unread-badge" className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
      </Button>
    )}>
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && <button onClick={() => markAll.mutate()} disabled={markAll.isPending} className="flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>}
          </div>
          <div className="scroll-thin max-h-96 overflow-y-auto">
            {isLoading && <div className="space-y-2 p-3" role="status" aria-label="Loading notifications"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>}
            {isError && (
              <div className="px-3 py-6 text-center text-sm" role="alert">
                <p className="text-muted-foreground">Couldn’t load notifications.</p>
                <button onClick={() => refetch()} className="mt-1 text-xs text-primary hover:underline">Try again</button>
              </div>
            )}
            {data && !data.items.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">You’re all caught up.</p>}
            {data?.items.map((n) => {
              const Icon = ICONS[n.type] ?? Bell;
              const { href, crossOrg } = notificationTarget(n, orgId, memberOrgIds);
              return (
                <button
                  key={n.id}
                  onClick={() => {
                    if (!n.readAt) markRead.mutate(n.id);
                    close();
                    if (href) navigate(href);
                    else if (crossOrg) toast.info("That notification belongs to an organization you can no longer access.");
                  }}
                  className={cn("flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left hover:bg-accent", !n.readAt && "bg-accent/40")}
                  data-unread={!n.readAt}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1"><span className="block text-sm">{describeNotification(n)}</span><span className="text-xs text-muted-foreground">{timeAgo(n.createdAt)}</span></span>
                  {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Popover>
  );
}
