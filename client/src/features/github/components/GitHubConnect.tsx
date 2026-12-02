import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Github, Info, RefreshCw } from "lucide-react";
import { githubApi } from "../githubApi";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/Feedback";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { toast } from "@/components/ui/toast";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";

export function GitHubConnect({ compact = false }: { compact?: boolean }) {
  const { orgId, can } = useOrg();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["github", orgId, "status"], queryFn: () => githubApi.status(orgId) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["github", orgId] });

  // The server returns a github.com URL (with a signed state); GitHub sends the browser back to /github afterwards.
  const install = useMutation({ mutationFn: () => githubApi.install(orgId), onSuccess: ({ url }) => window.location.assign(url), onError: (e) => toast.error(getErrorMessage(e)) });
  const sync = useMutation({
    mutationFn: () => githubApi.sync(orgId),
    onSuccess: (r) => { refresh(); toast.success(`Synced ${r.synced} repositories${r.removed ? `, removed ${r.removed}` : ""}`); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const disconnect = useMutation({ mutationFn: (id: string) => githubApi.disconnect(orgId, id), onSuccess: () => { refresh(); toast.success("GitHub disconnected"); }, onError: (e) => toast.error(getErrorMessage(e)) });

  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (error) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>;
  const installs = data?.installations ?? [];
  const connected = installs.length > 0;
  const admin = can("ADMIN");

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <span className="rounded-xl bg-foreground p-2.5 text-background"><Github className="h-6 w-6" /></span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-semibold">GitHub {connected && <span className="flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" />Connected</span>}</p>
            <p className="text-sm text-muted-foreground">
              {connected ? `Pull requests and branches from ${installs.map((i) => i.accountLogin).join(", ")} now flow into your issues.` : "Install the DevCollab GitHub App so branches and pull requests move your issues automatically."}
            </p>
          </div>
          {admin && (
            <div className="flex flex-wrap gap-2">
              {connected && <Button variant="outline" onClick={() => sync.mutate()} loading={sync.isPending} disabled={!data?.configured} title={data?.configured ? undefined : "Needs GitHub App credentials on the server"}><RefreshCw className="h-4 w-4" />Sync</Button>}
              <Button onClick={() => install.mutate()} loading={install.isPending} disabled={!data?.configured} variant={connected ? "outline" : "default"}>{connected ? "Add repositories" : "Connect GitHub"}</Button>
            </div>
          )}
        </div>

        {connected && (
          <ul className="divide-y rounded-lg border">
            {installs.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Github className="h-4 w-4 text-muted-foreground" /><span className="font-medium">{i.accountLogin}</span><span className="text-xs text-muted-foreground">{i.accountType}</span>
                <span className="flex-1" />
                {admin && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(i.id)}>Disconnect</Button>}
              </li>
            ))}
          </ul>
        )}

        {!compact && !data?.configured && (
          <p className="flex items-start gap-2 rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>The server has no GitHub App credentials yet, so “Connect” is disabled. Set <code>GITHUB_APP_ID</code>, <code>GITHUB_APP_PRIVATE_KEY</code>, <code>GITHUB_APP_SLUG</code> and <code>GITHUB_WEBHOOK_SECRET</code> (see docs/github-integration.md). Webhook events for an already-connected installation are processed regardless.</span>
          </p>
        )}
      </CardContent>
      <ConfirmDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)} destructive title="Disconnect GitHub?" description="Repositories and their pull request history are removed from DevCollab and the app is uninstalled from that account. Issues keep their branch names." confirmLabel="Disconnect" onConfirm={() => confirm && disconnect.mutateAsync(confirm)} />
    </Card>
  );
}
