import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, KanbanSquare, List, Plus, Settings } from "lucide-react";
import { projectApi } from "../projectApi";
import { issueApi } from "@/features/issues/issueApi";
import { useLabels } from "@/features/issues/labelApi";
import { useMembers } from "@/features/members/memberApi";
import { IssueFilters } from "@/features/issues/components/IssueFilters";
import { hasActiveFilters, parseIssueFilters, parsePage, withIssueFilters } from "@/features/issues/issueFilters";
import { IssueModal } from "@/features/issues/components/IssueModal";
import { KanbanBoard } from "@/features/kanban/components/KanbanBoard";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTable, type Column } from "@/components/common/DataTable";
import { Pagination } from "@/components/common/Pagination";
import { PriorityBadge, StatusBadge } from "@/components/common/Badges";
import { EmptyState, ErrorState } from "@/components/common/Feedback";
import { toast } from "@/components/ui/toast";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import { formatDate, isOverdue } from "@/utils/date";
import { cn } from "@/lib/utils";
import type { Issue, IssueFilterValues, IssueList, IssueStatus } from "@/types/issue.types";

const BOARD_LIMIT = 200; // server maximum per page
const LIST_LIMIT = 20;

export function ProjectDetailsPage() {
  const { projectId = "" } = useParams();
  const { orgId, can } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "list" ? "list" : "board";
  // Filters and page live in the URL, so opening an issue and pressing Back returns to the same filtered view.
  // The board has no status filter (its columns ARE the statuses), so a leftover ?status= is ignored there
  // instead of silently hiding three of the four columns.
  const urlFilters = useMemo(() => parseIssueFilters(params), [params]);
  const filters = useMemo<IssueFilterValues>(() => (view === "board" ? { ...urlFilters, status: "" } : urlFilters), [urlFilters, view]);
  const page = view === "list" ? parsePage(params.get("page")) : 1;
  const writeParams = (next: URLSearchParams) => setParams(next, { replace: true });
  const [modal, setModal] = useState<{ open: boolean; status?: IssueStatus }>({ open: false });

  const { data: members = [] } = useMembers(orgId);
  const { data: labels = [] } = useLabels(orgId);
  const project = useQuery({ queryKey: ["project", orgId, projectId], queryFn: () => projectApi.get(orgId, projectId) });
  const summary = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId), select: (l) => l.find((p) => p.id === projectId) });
  const issues = useQuery({
    queryKey: ["issues", orgId, projectId, view, filters, view === "list" ? page : 0],
    queryFn: () => issueApi.listForProject(orgId, projectId, { ...filters, ...(view === "list" ? { page, limit: LIST_LIMIT } : { limit: BOARD_LIMIT }) }),
    placeholderData: (prev) => prev,
  });

  // Optimistic drag & drop: update the cache instantly, roll back if the server refuses.
  const move = useMutation({
    mutationFn: (v: { id: string; status: IssueStatus; position: number }) => issueApi.update(orgId, v.id, { status: v.status, position: v.position }),
    onMutate: async (v) => {
      const key = ["issues", orgId, projectId];
      await qc.cancelQueries({ queryKey: key });
      const snapshots = qc.getQueriesData<IssueList>({ queryKey: key });
      qc.setQueriesData<IssueList>({ queryKey: key }, (old) => old && { ...old, items: old.items.map((i) => (i.id === v.id ? { ...i, status: v.status, position: v.position } : i)) });
      return { snapshots };
    },
    onError: (e, _v, ctx) => { ctx?.snapshots.forEach(([k, d]) => qc.setQueryData(k, d)); toast.error(getErrorMessage(e, "Couldn’t move that issue")); },
    onSettled: () => { for (const k of ["issues", "projects", "analytics", "activity"]) qc.invalidateQueries({ queryKey: [k, orgId] }); },
  });

  const setView = (v: string) => {
    const next = withIssueFilters(params, v === "list" ? urlFilters : { ...urlFilters, status: "" }, 1);
    if (v === "list") next.set("view", "list"); else next.delete("view");
    writeParams(next);
  };
  const changeFilters = (f: IssueFilterValues) => writeParams(withIssueFilters(params, f, 1));
  const changePage = (p: number) => writeParams(withIssueFilters(params, urlFilters, p));

  // If the current page no longer exists (issues were deleted, or the URL was edited), step back to the last one.
  const total = issues.data?.total;
  useEffect(() => {
    if (view !== "list" || total === undefined) return;
    const last = Math.max(1, Math.ceil(total / LIST_LIMIT));
    if (page > last) writeParams(withIssueFilters(params, urlFilters, last));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, page, view]);
  const openIssue = (id: string) => navigate(`/o/${orgId}/issues/${id}`);

  if (project.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-96 w-full" /></div>;
  if (project.error || !project.data) return <ErrorState error={project.error ?? new Error("Project not found")} onRetry={() => project.refetch()} />;
  const p = project.data;
  const progress = summary.data?.progress ?? 0;
  const key = p.key;

  const columns: Column<Issue>[] = [
    { key: "key", header: "Key", className: "w-24 font-mono text-xs text-muted-foreground", cell: (i) => `${key}-${i.number}` },
    { key: "title", header: "Title", cell: (i) => <Link to={`/o/${orgId}/issues/${i.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline focus-visible:underline focus-visible:outline-none">{i.title}</Link> },
    { key: "status", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
    { key: "priority", header: "Priority", cell: (i) => <PriorityBadge priority={i.priority} /> },
    { key: "assignee", header: "Assignee", cell: (i) => i.assignee ? <span className="flex items-center gap-2"><Avatar name={i.assignee.name} className="h-5 w-5 text-[9px]" />{i.assignee.name}</span> : <span className="text-muted-foreground">—</span> },
    { key: "due", header: "Due", cell: (i) => <span className={cn(isOverdue(i.dueDate, i.status === "DONE") && "font-medium text-destructive")}>{formatDate(i.dueDate)}</span> },
  ];

  const empty = !issues.isLoading && issues.data?.items.length === 0;
  const filtered = hasActiveFilters(filters);

  return (
    <div className="mx-auto max-w-[110rem]">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><h1 className="truncate text-2xl font-semibold tracking-tight">{p.name}</h1><Badge className="bg-accent font-mono text-accent-foreground">{p.key}</Badge>{p.status === "ARCHIVED" && <Badge>Archived</Badge>}</div>
          {p.description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{p.description}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <div className="flex w-48 items-center gap-2"><Progress value={progress} /><span className="text-xs font-medium text-foreground">{progress}%</span></div>
            {p.deadline && <span className={cn("flex items-center gap-1", isOverdue(p.deadline, progress === 100) && "font-medium text-destructive")}><CalendarDays className="h-4 w-4" />Due {formatDate(p.deadline)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Tabs value={view} onChange={setView} items={[{ id: "board", label: "Board" }, { id: "list", label: "List" }]} />
          {can("ADMIN") && <Button variant="outline" size="icon" asChild><Link to={`/o/${orgId}/projects/${projectId}/settings`} aria-label="Project settings"><Settings className="h-4 w-4" /></Link></Button>}
          {can("MEMBER") && <Button onClick={() => setModal({ open: true })}><Plus className="h-4 w-4" />New issue</Button>}
        </div>
      </div>

      <div className="mb-4"><IssueFilters values={filters} onChange={changeFilters} members={members} labels={labels} showStatus={view === "list"} /></div>

      {issues.error && <ErrorState error={issues.error} onRetry={() => issues.refetch()} />}
      {issues.isLoading && <Skeleton className="h-96 w-full" />}

      {issues.data && view === "board" && (
        <>
          <KanbanBoard issues={issues.data.items} projectKey={key} canEdit={can("MEMBER")} onMove={(id, status, position) => move.mutate({ id, status, position })} onOpen={openIssue} onAdd={(status) => setModal({ open: true, status })} />
          {issues.data.total > BOARD_LIMIT && <p className="mt-3 text-center text-xs text-muted-foreground">Showing the first {BOARD_LIMIT} of {issues.data.total} issues. Use filters to narrow the board.</p>}
          {empty && <p className="mt-3 text-center text-sm text-muted-foreground">{filtered ? "No issues match these filters." : "No issues yet — create the first one to get started."}</p>}
        </>
      )}

      {issues.data && view === "list" && (
        <Card className="overflow-hidden">
          <DataTable columns={columns} data={issues.data.items} rowKey={(i) => i.id} onRowClick={(i) => openIssue(i.id)} empty={<EmptyState icon={<List className="h-5 w-5" />} title={filtered ? "No issues match these filters" : "No issues yet"} action={!filtered && can("MEMBER") ? <Button onClick={() => setModal({ open: true })}><Plus className="h-4 w-4" />New issue</Button> : undefined} />} />
          <Pagination page={page} limit={LIST_LIMIT} total={issues.data.total} onPageChange={changePage} />
        </Card>
      )}

      <IssueModal open={modal.open} onOpenChange={(o) => setModal((m) => ({ ...m, open: o }))} orgId={orgId} projectId={projectId} defaultStatus={modal.status} />
      {!can("MEMBER") && <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground"><KanbanSquare className="h-3.5 w-3.5" />You have view-only access to this board.</p>}
    </div>
  );
}
