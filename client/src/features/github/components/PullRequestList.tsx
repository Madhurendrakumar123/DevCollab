import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { githubApi } from "../githubApi";
import { Card } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { Pagination } from "@/components/common/Pagination";
import { EmptyState, ErrorState } from "@/components/common/Feedback";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { useOrg } from "@/hooks/useOrg";
import { timeAgo } from "@/utils/date";
import { cn } from "@/lib/utils";
import type { PullRequestState } from "@/types/github.types";

const LIMIT = 10;
const TABS = [{ id: "", label: "All" }, { id: "OPEN", label: "Open" }, { id: "MERGED", label: "Merged" }, { id: "CLOSED", label: "Closed" }];
const ICON = { OPEN: [GitPullRequest, "text-emerald-600"], MERGED: [GitMerge, "text-violet-600"], CLOSED: [GitPullRequestClosed, "text-red-600"] } as const;
const DRAFT = [GitPullRequestDraft, "text-muted-foreground"] as const;

export function PullRequestList() {
  const { orgId } = useOrg();
  const [state, setState] = useState<PullRequestState | "">("");
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["github", orgId, "prs", state, page], queryFn: () => githubApi.pullRequests(orgId, { state, page, limit: LIMIT }), placeholderData: (p) => p });

  return (
    <div className="space-y-3">
      <Tabs items={TABS} value={state} onChange={(v) => { setState(v as PullRequestState | ""); setPage(1); }} />
      <Card className="overflow-hidden">
        {isLoading && <LoadingSpinner />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && !data.items.length && <EmptyState icon={<GitPullRequest className="h-5 w-5" />} title="No pull requests yet" description="Open a PR from a branch named after an issue (e.g. feat/dev-12-…) and it shows up here, linked to that issue." />}
        <ul className="divide-y">
          {data?.items.map((pr) => {
            const [Icon, tone] = pr.isDraft && pr.state === "OPEN" ? DRAFT : ICON[pr.state];
            return (
              <li key={pr.id} className="flex items-start gap-3 px-5 py-3.5">
                <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone)} />
                <div className="min-w-0 flex-1">
                  <a href={pr.url} target="_blank" rel="noreferrer noopener" className="truncate text-sm font-medium hover:underline">{pr.title}</a>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{pr.repository.fullName}#{pr.number}</span>
                    {pr.branchName && <span className="flex items-center gap-1 font-mono"><GitBranch className="h-3 w-3" />{pr.branchName}</span>}
                    {pr.authorLogin && <span>by {pr.authorLogin}</span>}
                    <span>{timeAgo(pr.updatedAt)}</span>
                  </div>
                </div>
                {pr.issue ? <Link to={`/o/${orgId}/issues/${pr.issue.id}`} className="shrink-0 rounded-md bg-accent px-2 py-1 font-mono text-xs text-accent-foreground hover:underline" title={pr.issue.title}>{pr.issue.project.key}-{pr.issue.number}</Link> : <span className="shrink-0 text-xs text-muted-foreground">not linked</span>}
              </li>
            );
          })}
        </ul>
        {data && <Pagination page={page} limit={LIMIT} total={data.total} onPageChange={setPage} />}
      </Card>
    </div>
  );
}
