import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatDate, isOverdue } from "@/utils/date";
import { cn } from "@/lib/utils";
import type { ProjectListItem } from "@/types/project.types";

export function ProjectCard({ project, orgId }: { project: ProjectListItem; orgId: string }) {
  const overdue = isOverdue(project.deadline, project.progress === 100);
  return (
    <Link to={`/o/${orgId}/projects/${project.id}`} className="group block focus-visible:outline-none">
      <Card className="h-full p-5 transition-all group-hover:-translate-y-0.5 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><h3 className="truncate font-semibold">{project.name}</h3><p className="mt-0.5 line-clamp-2 min-h-[2.5rem] text-sm text-muted-foreground">{project.description || "No description"}</p></div>
          <Badge className="shrink-0 bg-accent font-mono text-accent-foreground">{project.key}</Badge>
        </div>
        <div className="mt-4"><div className="mb-1.5 flex justify-between text-xs"><span className="text-muted-foreground">Progress</span><span className="font-medium">{project.progress}%</span></div><Progress value={project.progress} barClassName={project.progress === 100 ? "bg-success" : undefined} /></div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" />{project.completedIssues}/{project._count.issues} done</span>
          <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{project._count.members}</span>
          {project.deadline && <span className={cn("flex items-center gap-1", overdue && "font-medium text-destructive")}><CalendarDays className="h-3.5 w-3.5" />{formatDate(project.deadline)}</span>}
          {project.status === "ARCHIVED" && <Badge>Archived</Badge>}
        </div>
      </Card>
    </Link>
  );
}
