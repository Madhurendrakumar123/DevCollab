import { ExternalLink, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/utils/date";
import { cn } from "@/lib/utils";
import type { PullRequest } from "@/types/github.types";

const META = {
  OPEN: { icon: GitPullRequest, label: "Open", tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300" },
  MERGED: { icon: GitMerge, label: "Merged", tone: "bg-violet-500/10 text-violet-600 dark:text-violet-300" },
  CLOSED: { icon: GitPullRequestClosed, label: "Closed", tone: "bg-red-500/10 text-red-600 dark:text-red-300" },
} as const;

export function PullRequestCard({ pr }: { pr: PullRequest }) {
  const m = META[pr.state];
  const Icon = m.icon;
  return (
    <a href={pr.url} target="_blank" rel="noreferrer noopener" className="flex items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50">
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", m.tone.split(" ")[1])} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2"><span className="truncate text-sm font-medium">{pr.title}</span><span className="text-xs text-muted-foreground">{pr.repository ? `${pr.repository.fullName}#${pr.number}` : `#${pr.number}`}</span></div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <Badge className={m.tone}>{pr.isDraft && pr.state === "OPEN" ? "Draft" : m.label}</Badge>
          {pr.branchName && <span className="flex items-center gap-1 font-mono"><GitBranch className="h-3 w-3" />{pr.branchName}</span>}
          {pr.mergedAt ? <span>Merged {formatDate(pr.mergedAt)}</span> : <span>Opened {formatDate(pr.createdAt)}</span>}
        </div>
      </div>
      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
    </a>
  );
}
