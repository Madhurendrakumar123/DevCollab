import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { socket, SOCKET_EVENTS } from "@/lib/socket";
import { tokenStore } from "@/lib/axios";

/**
 * Real-time layer. The server broadcasts issue/comment/pull-request events to the `org:<id>` room;
 * we use them as cache-invalidation signals so every open board / issue stays fresh.
 * (Notifications are persisted server-side but not pushed yet, so they poll - see NotificationBell.)
 */
export function useSocket(orgId: string) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(socket.connected);

  useEffect(() => {
    if (!orgId || !tokenStore.get()) return;

    const join = () => socket.emit("org:join", orgId, () => undefined);
    const onConnect = () => { setConnected(true); join(); }; // re-join the room after every reconnect
    const onDisconnect = () => setConnected(false);

    const refreshOrgData = () => {
      qc.invalidateQueries({ queryKey: ["analytics", orgId] });
      qc.invalidateQueries({ queryKey: ["projects", orgId] });
      qc.invalidateQueries({ queryKey: ["activity", orgId] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    };
    const onIssueCreated = () => { qc.invalidateQueries({ queryKey: ["issues", orgId] }); refreshOrgData(); };
    const onIssueUpdated = (issue?: { id?: string }) => {
      qc.invalidateQueries({ queryKey: ["issues", orgId] });
      if (issue?.id) qc.invalidateQueries({ queryKey: ["issue", orgId, issue.id] });
      refreshOrgData();
    };
    const onComment = (p?: { issueId?: string }) => {
      if (p?.issueId) {
        qc.invalidateQueries({ queryKey: ["comments", orgId, p.issueId] });
        qc.invalidateQueries({ queryKey: ["issue", orgId, p.issueId] });
      }
      refreshOrgData();
    };

    // A GitHub webhook changed a pull request: refresh the PR list. (The linked issue also arrives as issue:updated.)
    const onPullRequest = () => {
      qc.invalidateQueries({ queryKey: ["github", orgId, "prs"] });
      qc.invalidateQueries({ queryKey: ["issues", orgId] });
      refreshOrgData();
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on(SOCKET_EVENTS.ISSUE_CREATED, onIssueCreated);
    socket.on(SOCKET_EVENTS.ISSUE_UPDATED, onIssueUpdated);
    socket.on(SOCKET_EVENTS.COMMENT_CREATED, onComment);
    socket.on(SOCKET_EVENTS.PULL_REQUEST_UPDATED, onPullRequest);

    if (socket.connected) onConnect(); else socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off(SOCKET_EVENTS.ISSUE_CREATED, onIssueCreated);
      socket.off(SOCKET_EVENTS.ISSUE_UPDATED, onIssueUpdated);
      socket.off(SOCKET_EVENTS.COMMENT_CREATED, onComment);
      socket.off(SOCKET_EVENTS.PULL_REQUEST_UPDATED, onPullRequest);
      socket.disconnect();
    };
  }, [orgId, qc]);

  return { connected };
}
