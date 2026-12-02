import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, CircleDashed, FolderKanban, GitPullRequest, Percent } from "lucide-react";
import { analyticsApi } from "../analyticsApi";
import { StatCard } from "../components/StatCard";
import { ProjectProgressChart, StatusDonut, WorkloadChart } from "../components/Charts";
import { projectApi } from "@/features/projects/projectApi";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/Feedback";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/useOrg";

export function AnalyticsPage() {
  const { orgId } = useOrg();
  const stats = useQuery({ queryKey: ["analytics", orgId], queryFn: () => analyticsApi.dashboard(orgId) });
  const projects = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId) });
  const d = stats.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Analytics" description="Delivery progress and team workload across the organization." />
      {stats.error && <ErrorState error={stats.error} onRetry={() => stats.refetch()} />}
      {stats.isLoading && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>}
      {d && d.totalIssues === 0 && d.activeProjects === 0 && (
        <Card><EmptyState icon={<FolderKanban className="h-5 w-5" />} title="No data to chart yet" description="Create a project and some issues, and delivery progress shows up here." /></Card>
      )}
      {d && (d.totalIssues > 0 || d.activeProjects > 0) && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard icon={FolderKanban} label="Active projects" value={d.activeProjects} />
            <StatCard icon={CircleDashed} label="Pending issues" value={d.pendingIssues} tone="text-blue-600 bg-blue-500/10" />
            <StatCard icon={CheckCircle2} label="Completed issues" value={d.completedIssues} tone="text-emerald-600 bg-emerald-500/10" />
            <StatCard icon={GitPullRequest} label="Open pull requests" value={d.openPullRequests} tone="text-violet-600 bg-violet-500/10" />
            <StatCard icon={AlertTriangle} label="Overdue issues" value={d.overdueIssues} tone="text-red-600 bg-red-500/10" />
            <StatCard icon={Percent} label="Completion rate" value={`${d.completionRate}%`} hint={`${d.completedIssues} of ${d.totalIssues} done`} tone="text-amber-600 bg-amber-500/10" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader><CardTitle>Issues by status</CardTitle><CardDescription>Where work currently sits.</CardDescription></CardHeader><CardContent><StatusDonut byStatus={d.byStatus} total={d.totalIssues} /></CardContent></Card>
            <Card><CardHeader><CardTitle>Team workload</CardTitle><CardDescription>Open issues per assignee.</CardDescription></CardHeader><CardContent><WorkloadChart workload={d.workload} /></CardContent></Card>
          </div>
          <Card><CardHeader><CardTitle>Project progress</CardTitle><CardDescription>Share of issues completed per project.</CardDescription></CardHeader><CardContent>{projects.isLoading ? <Skeleton className="h-44 w-full" /> : projects.isError ? <ErrorState error={projects.error} onRetry={() => projects.refetch()} /> : <ProjectProgressChart projects={(projects.data ?? []).filter((p) => p.status === "ACTIVE").map((p) => ({ name: p.name, progress: p.progress }))} />}</CardContent></Card>
        </>
      )}
    </div>
  );
}
