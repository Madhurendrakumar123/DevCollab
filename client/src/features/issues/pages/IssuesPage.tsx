import { useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import { issueApi } from "../issueApi";
import { useLabels } from "../labelApi";
import { IssueFilters } from "../components/IssueFilters";
import { hasActiveFilters, parseIssueFilters, parsePage, withIssueFilters } from "../issueFilters";
import { projectApi } from "@/features/projects/projectApi";
import { useMembers } from "@/features/members/memberApi";
import { DataTable, type Column } from "@/components/common/DataTable";
import { Pagination } from "@/components/common/Pagination";
import { PriorityBadge, StatusBadge } from "@/components/common/Badges";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/Feedback";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { useOrg } from "@/hooks/useOrg";
import { cn } from "@/lib/utils";
import { formatDate, isOverdue } from "@/utils/date";
import { issueKey } from "@/utils/formatters";
import type { Issue, IssueFilterValues } from "@/types/issue.types";
import type { ProjectListItem } from "@/types/project.types";

const LIMIT = 25;

/** Every issue across the organization's projects, with search, filters and server-side pagination. */
export function IssuesPage() {
  const { orgId } = useOrg();
  const { user } = useAuth();
  const navigate = useNavigate();
  // Filters and page live in the URL: shareable, and Back from an issue returns to the same view.
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseIssueFilters(params), [params]);
  const page = parsePage(params.get("page"));
  const write = (f: IssueFilterValues, p = 1) => setParams(withIssueFilters(params, f, p), { replace: true });

  const { data: members = [] } = useMembers(orgId);
  const { data: labels = [] } = useLabels(orgId);
  // The org-wide list does not embed the project, so resolve keys from the (cached, shared) projects list.
  const projects = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId) });
  const projectById = useMemo(() => new Map<string, ProjectListItem>((projects.data ?? []).map((p: ProjectListItem) => [p.id, p])), [projects.data]);

  const issues = useQuery({
    queryKey: ["issues", orgId, "org", filters, page],
    queryFn: () => issueApi.listForOrg(orgId, { ...filters, page, limit: LIMIT }),
    // Keep the previous page on screen while paging/filtering, but never another organization's rows.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === orgId ? prev : undefined),
  });

  const total = issues.data?.total;
  useEffect(() => {
    if (total === undefined) return;
    const last = Math.max(1, Math.ceil(total / LIMIT));
    if (page > last) write(filters, last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, page]);

  const mine = !!user && filters.assigneeId === user.id;
  const filtered = hasActiveFilters(filters);
  const openIssue = (id: string) => navigate(`/o/${orgId}/issues/${id}`);

  const columns: Column<Issue>[] = [
    { key: "key", header: "Key", className: "w-28 font-mono text-xs text-muted-foreground", cell: (i) => issueKey(projectById.get(i.projectId)?.key, i.number) },
    { key: "title", header: "Title", cell: (i) => <Link to={`/o/${orgId}/issues/${i.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline focus-visible:underline focus-visible:outline-none">{i.title}</Link> },
    { key: "project", header: "Project", cell: (i) => <span className="text-muted-foreground">{projectById.get(i.projectId)?.name ?? "—"}</span> },
    { key: "status", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
    { key: "priority", header: "Priority", cell: (i) => <PriorityBadge priority={i.priority} /> },
    { key: "assignee", header: "Assignee", cell: (i) => i.assignee ? <span className="flex items-center gap-2"><Avatar name={i.assignee.name} src={i.assignee.avatarUrl} className="h-5 w-5 text-[9px]" />{i.assignee.name}</span> : <span className="text-muted-foreground">—</span> },
    { key: "due", header: "Due", cell: (i) => <span className={cn(isOverdue(i.dueDate, i.status === "DONE") && "font-medium text-destructive")}>{formatDate(i.dueDate)}</span> },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Issues" description="Every issue across all projects in this organization." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={mine ? "mine" : "all"}
          onChange={(v) => write({ ...filters, assigneeId: v === "mine" ? user?.id : "" })}
          items={[{ id: "all", label: "All issues" }, { id: "mine", label: "Assigned to me" }]}
        />
      </div>
      <div className="mb-4"><IssueFilters values={filters} onChange={(f) => write(f)} members={members} labels={labels} showStatus /></div>

      {issues.error && !issues.data ? <ErrorState error={issues.error} onRetry={() => issues.refetch()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns}
            data={issues.data?.items ?? []}
            loading={issues.isLoading}
            rowKey={(i) => i.id}
            onRowClick={(i) => openIssue(i.id)}
            empty={<EmptyState
              icon={<ListChecks className="h-5 w-5" />}
              title={filtered ? "No issues match these filters" : "No issues yet"}
              description={filtered ? "Try removing a filter or searching for something else." : "Issues created in any project will show up here."}
            />}
          />
          {issues.data && <Pagination page={page} limit={LIMIT} total={issues.data.total} onPageChange={(p) => write(filters, p)} />}
        </Card>
      )}
    </div>
  );
}
