import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, FolderKanban, GitPullRequest, Plus } from "lucide-react";
import { analyticsApi } from "@/features/analytics/analyticsApi";
import { StatCard } from "@/features/analytics/components/StatCard";
import { projectApi } from "@/features/projects/projectApi";
import { ProjectFormDialog } from "@/features/projects/components/ProjectFormDialog";
import { ActivityTimeline } from "@/features/activity/components/ActivityTimeline";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/Feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { useOrg } from "@/hooks/useOrg";

export function DashboardPage() {
  const { orgId, org, can } = useOrg();
  const { user } = useAuth();
  const [newProject, setNewProject] = useState(false);
  const stats = useQuery({ queryKey: ["analytics", orgId], queryFn: () => analyticsApi.dashboard(orgId) });
  const projects = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId) });
  const d = stats.data;
  const active = (projects.data ?? []).filter((p) => p.status === "ACTIVE");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={`Welcome back${user ? `, ${user.name.split(" ")[0]}` : ""}`} description={`Here’s what’s happening in ${org?.name ?? "your workspace"}.`} actions={can("ADMIN") && <Button onClick={() => setNewProject(true)}><Plus className="h-4 w-4" />New project</Button>} />

      {stats.error && !d ? (
        <Card><ErrorState error={stats.error} onRetry={() => stats.refetch()} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stats.isLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />) : (
            <>
              <StatCard icon={FolderKanban} label="Active projects" value={d?.activeProjects ?? 0} />
              <StatCard icon={CircleDashed} label="Pending issues" value={d?.pendingIssues ?? 0} hint={d?.overdueIssues ? `${d.overdueIssues} overdue` : undefined} tone="text-blue-600 bg-blue-500/10" />
              <StatCard icon={CheckCircle2} label="Completed" value={d?.completedIssues ?? 0} hint={`${d?.completionRate ?? 0}% completion`} tone="text-emerald-600 bg-emerald-500/10" />
              <StatCard icon={GitPullRequest} label="Open pull requests" value={d?.openPullRequests ?? 0} tone="text-violet-600 bg-violet-500/10" />
            </>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle>Projects</CardTitle><Link to={`/o/${orgId}/projects`} className="text-xs text-primary hover:underline">View all</Link></CardHeader>
          <CardContent>
            {projects.isLoading && <Skeleton className="h-32" />}
            {projects.error && !projects.data && <ErrorState error={projects.error} onRetry={() => projects.refetch()} />}
            {!projects.isLoading && !(projects.error && !projects.data) && !active.length && <EmptyState icon={<FolderKanban className="h-5 w-5" />} title="No projects yet" description={can("ADMIN") ? "Create a project to start planning." : "Ask an admin to create a project."} />}
            <ul className="space-y-4">
              {active.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <Link to={`/o/${orgId}/projects/${p.id}`} className="block rounded-lg p-2 -m-2 hover:bg-muted/50">
                    <div className="mb-1.5 flex items-center justify-between text-sm"><span className="font-medium">{p.name}</span><span className="text-xs text-muted-foreground">{p.completedIssues}/{p._count.issues} · {p.progress}%</span></div>
                    <Progress value={p.progress} />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
          <CardContent><ActivityTimeline orgId={orgId} limit={10} linkIssues /></CardContent>
        </Card>
      </div>
      <ProjectFormDialog open={newProject} onOpenChange={setNewProject} orgId={orgId} />
    </div>
  );
}
