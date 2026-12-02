import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, GitMerge, GitPullRequest, UserCheck } from "lucide-react";
import { githubApi } from "../githubApi";
import { GitHubConnect } from "../components/GitHubConnect";
import { PullRequestList } from "../components/PullRequestList";
import { RepositoryList } from "../components/RepositoryList";
import { ErrorState, PageHeader } from "@/components/common/Feedback";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { useOrg } from "@/hooks/useOrg";

const FLOW = [
  { icon: UserCheck, title: "Assign", text: "A developer picks up an issue like DEV-12." },
  { icon: GitBranch, title: "Branch", text: "Pushing feat/dev-12-… moves it to In Progress." },
  { icon: GitPullRequest, title: "Pull request", text: "Opening a PR links it and moves the issue to In Review." },
  { icon: GitMerge, title: "Merge", text: "Merging the PR marks the issue Done." },
];

// The API redirects back here after the GitHub install flow with ?github=<result>.
const RESULTS: Record<string, [("success" | "error" | "info"), string]> = {
  connected: ["success", "GitHub connected. Your repositories were imported."],
  pending: ["info", "Install requested. An owner of that GitHub account must approve it first."],
  forbidden: ["error", "You need to be an admin of this organization to connect GitHub."],
  unverified: ["error", "We couldn’t verify you have access to that GitHub installation."],
  already_connected: ["error", "That GitHub installation is already connected to another organization."],
  invalid: ["error", "GitHub returned an invalid installation."],
  invalid_state: ["error", "That connection link expired or was already used. Start the GitHub connection again."],
  suspended: ["error", "That GitHub installation is suspended. Unsuspend it on GitHub, then sync again."],
  error: ["error", "Something went wrong while connecting to GitHub. Please try again."],
};

export function GitHubPage() {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const repos = useQuery({ queryKey: ["github", orgId, "repos"], queryFn: () => githubApi.repositories(orgId) });

  useEffect(() => {
    const result = params.get("github");
    if (!result) return;
    const [kind, message] = RESULTS[result] ?? RESULTS.error;
    toast[kind](message);
    qc.invalidateQueries({ queryKey: ["github", orgId] });
    setParams({}, { replace: true });
  }, [params, setParams, qc, orgId]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="GitHub" description="Connect repositories so development activity moves your issues for you." />
      <GitHubConnect />
      <Card>
        <CardContent className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className="flex gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground"><Icon className="h-4 w-4" /></span><div><p className="text-sm font-semibold">{i + 1}. {title}</p><p className="text-xs text-muted-foreground">{text}</p></div></div>
          ))}
        </CardContent>
      </Card>
      <section>
        <h2 className="mb-3 text-sm font-semibold">Repositories</h2>
        {repos.isLoading ? <LoadingSpinner /> : repos.isError ? <ErrorState error={repos.error} onRetry={() => repos.refetch()} /> : <RepositoryList repositories={repos.data ?? []} />}
      </section>
      <section>
        <h2 className="mb-3 text-sm font-semibold">Pull request activity</h2>
        <PullRequestList />
      </section>
    </div>
  );
}
