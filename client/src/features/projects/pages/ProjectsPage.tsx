import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FolderKanban, Plus } from "lucide-react";
import { projectApi } from "../projectApi";
import { ProjectCard } from "../components/ProjectCard";
import { ProjectFormDialog } from "../components/ProjectFormDialog";
import { parsePage } from "@/features/issues/issueFilters";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/Feedback";
import { Pagination } from "@/components/common/Pagination";
import { SearchBar } from "@/components/common/SearchBar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/useOrg";

const PAGE_SIZE = 12;

export function ProjectsPage() {
  const { orgId, can } = useOrg();
  const [open, setOpen] = useState(false);
  // Search, the archived toggle and the page live in the URL so Back from a project returns to the same view.
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const archived = params.get("archived") === "1";
  const page = parsePage(params.get("page"));
  const update = (patch: { q?: string; archived?: boolean; page?: number }) => {
    const next = new URLSearchParams(params);
    if (patch.q !== undefined) { const v = patch.q.trim(); if (v) next.set("q", v); else next.delete("q"); }
    if (patch.archived !== undefined) { if (patch.archived) next.set("archived", "1"); else next.delete("archived"); }
    const p = patch.page ?? 1; // any filter change goes back to the first page
    if (p > 1) next.set("page", String(p)); else next.delete("page");
    setParams(next, { replace: true });
  };

  // The API returns every project (no server-side paging), so search and paging happen here.
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId) });
  const matches = useMemo(() => {
    const needle = q.toLowerCase();
    return (data ?? []).filter((p) => (archived || p.status === "ACTIVE") && (!needle || `${p.name} ${p.key}`.toLowerCase().includes(needle)));
  }, [data, q, archived]);
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const hasArchived = (data ?? []).some((p) => p.status === "ARCHIVED");
  const failed = !!error && !data;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Projects" description="Everything your teams are building, and how far along it is." actions={can("ADMIN") && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New project</Button>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchBar value={q} onSearch={(v) => update({ q: v })} placeholder="Search projects…" className="w-full sm:w-72" />
        {hasArchived && <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={archived} onChange={(e) => update({ archived: e.target.checked })} />Show archived</label>}
      </div>
      {isLoading && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-44" />)}</div>}
      {failed && <ErrorState error={error} onRetry={() => refetch()} />}
      {!isLoading && !failed && (visible.length ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visible.map((p) => <ProjectCard key={p.id} project={p} orgId={orgId} />)}</div>
          {matches.length > PAGE_SIZE && <div className="mt-4 overflow-hidden rounded-lg border bg-card [&>div]:border-t-0"><Pagination page={current} limit={PAGE_SIZE} total={matches.length} onPageChange={(p) => update({ page: p })} /></div>}
        </>
      ) : (
        <EmptyState
          icon={<FolderKanban className="h-5 w-5" />}
          title={data?.length ? "No projects match" : "No projects yet"}
          description={data?.length ? "Try a different search, or show archived projects." : can("ADMIN") ? "Create your first project to start tracking issues." : "An admin needs to create a project first."}
          action={can("ADMIN") && !data?.length ? <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New project</Button> : undefined}
        />
      ))}
      <ProjectFormDialog open={open} onOpenChange={setOpen} orgId={orgId} />
    </div>
  );
}
