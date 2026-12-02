import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Issue } from "@/types/issue.types";

/** The product's signature view: how far an issue has travelled from assignment to merged code. */
export function DevelopmentProgress({ issue }: { issue: Issue }) {
  const prs = issue.pullRequests ?? [];
  const merged = prs.some((p) => p.state === "MERGED");
  const steps = [
    { label: "Assigned", done: !!issue.assigneeId },
    { label: "Branch", done: !!issue.branchName || prs.some((p) => !!p.branchName) },
    { label: "Pull request", done: prs.length > 0 },
    { label: "In review", done: merged || issue.status === "IN_REVIEW" || prs.some((p) => p.state === "OPEN") },
    { label: "Merged", done: merged },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="flex items-start" aria-label="Development progress">
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex flex-1 flex-col items-center gap-1.5 text-center">
          {i > 0 && <span className={cn("absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2", steps[i - 1].done && s.done ? "bg-primary" : "bg-border")} />}
          <span className={cn("relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 bg-background text-xs", s.done ? "border-primary bg-primary text-primary-foreground" : i === current ? "border-primary" : "border-border text-muted-foreground")}>
            {s.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
          </span>
          <span className={cn("text-[11px] leading-tight", s.done || i === current ? "font-medium" : "text-muted-foreground")}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}
