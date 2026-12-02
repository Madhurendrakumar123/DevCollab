import { CalendarDays, GitPullRequest, MessageSquare } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { LabelChip } from "@/components/common/Badges";
import { cn } from "@/lib/utils";
import { PRIORITY_META } from "@/utils/constants";
import { formatDate, isOverdue } from "@/utils/date";
import { issueKey } from "@/utils/formatters";
import type { Issue } from "@/types/issue.types";

const PRIORITY_BAR: Record<Issue["priority"], string> = { URGENT: "bg-red-500", HIGH: "bg-orange-500", MEDIUM: "bg-sky-500", LOW: "bg-slate-400" };

export function IssueCard({ issue, projectKey, onClick, dragging }: { issue: Issue; projectKey?: string; onClick?: () => void; dragging?: boolean }) {
  const overdue = isOverdue(issue.dueDate, issue.status === "DONE");
  return (
    <div
      onClick={onClick}
      className={cn("group relative cursor-pointer overflow-hidden rounded-lg border bg-card p-3 pl-4 text-left shadow-sm transition-shadow hover:shadow-md", dragging && "rotate-1 shadow-xl ring-2 ring-primary/40")}
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", PRIORITY_BAR[issue.priority])} title={`${PRIORITY_META[issue.priority].label} priority`} />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-mono">{issueKey(projectKey, issue.number)}</span>
        {issue.assignee ? <Avatar name={issue.assignee.name} src={issue.assignee.avatarUrl} className="h-5 w-5 text-[9px]" /> : <span className="h-5 w-5 rounded-full border border-dashed" title="Unassigned" />}
      </div>
      <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug">{issue.title}</p>
      {issue.labels.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{issue.labels.slice(0, 3).map((l) => <LabelChip key={l.labelId} name={l.label.name} color={l.label.color} />)}{issue.labels.length > 3 && <span className="text-xs text-muted-foreground">+{issue.labels.length - 3}</span>}</div>}
      <div className="mt-2.5 flex items-center gap-3 text-xs text-muted-foreground">
        {issue.dueDate && <span className={cn("flex items-center gap-1", overdue && "font-medium text-destructive")}><CalendarDays className="h-3.5 w-3.5" />{formatDate(issue.dueDate)}</span>}
        {issue._count.comments > 0 && <span className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{issue._count.comments}</span>}
        {issue._count.pullRequests > 0 && <span className="flex items-center gap-1 text-violet-600 dark:text-violet-300"><GitPullRequest className="h-3.5 w-3.5" />{issue._count.pullRequests}</span>}
      </div>
    </div>
  );
}
