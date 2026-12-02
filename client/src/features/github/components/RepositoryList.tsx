import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Github, GitPullRequest, Lock } from "lucide-react";
import { githubApi } from "../githubApi";
import { projectApi } from "@/features/projects/projectApi";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { EmptyState } from "@/components/common/Feedback";
import { toast } from "@/components/ui/toast";
import { useOrg } from "@/hooks/useOrg";
import { getErrorMessage } from "@/services/api";
import type { Repository } from "@/types/github.types";

export function RepositoryList({ repositories }: { repositories: Repository[] }) {
  const { orgId, can } = useOrg();
  const qc = useQueryClient();
  const projects = useQuery({ queryKey: ["projects", orgId], queryFn: () => projectApi.list(orgId), enabled: can("ADMIN") });
  const link = useMutation({
    mutationFn: (v: { id: string; projectId: string | null }) => githubApi.linkRepository(orgId, v.id, v.projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["github", orgId, "repos"] }),
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!repositories.length) return <Card><EmptyState icon={<Github className="h-5 w-5" />} title="No repositories yet" description="Connect GitHub and choose repositories; they appear here with their pull request counts." /></Card>;
  return (
    <Card className="divide-y">
      {repositories.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
          <Github className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-mono text-sm">{r.fullName}</span>
          {r.isPrivate && <Badge><Lock className="h-3 w-3" />Private</Badge>}
          <span className="flex items-center gap-1 text-sm text-muted-foreground"><GitPullRequest className="h-4 w-4" />{r._count.pullRequests}</span>
          {can("ADMIN") ? (
            <Select className="h-8 w-44" value={r.projectId ?? ""} onChange={(e) => link.mutate({ id: r.id, projectId: e.target.value || null })} aria-label={`Project for ${r.fullName}`}>
              <option value="">No project</option>
              {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          ) : r.project ? <Badge className="bg-accent font-mono text-accent-foreground">{r.project.key}</Badge> : null}
        </div>
      ))}
    </Card>
  );
}
