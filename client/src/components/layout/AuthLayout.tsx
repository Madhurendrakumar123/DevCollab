import { Outlet } from "react-router-dom";
import { GitBranch, GitPullRequest, KanbanSquare, ShieldCheck } from "lucide-react";

const POINTS = [
  { icon: KanbanSquare, text: "Linear-style boards your whole team can drag, filter and share" },
  { icon: GitBranch, text: "Issues linked to real branches and pull requests" },
  { icon: GitPullRequest, text: "Merge a PR and the board moves by itself" },
  { icon: ShieldCheck, text: "Multi-tenant by design: every organization is isolated" },
];

export function AuthLayout() {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-fuchsia-300/20 blur-3xl" />
        <div className="relative flex items-center gap-2.5 text-xl font-semibold"><img src="/logo.svg" alt="" className="h-8 w-8" />DevCollab</div>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-bold leading-tight tracking-tight">Where tasks meet actual development.</h2>
          <p className="mt-4 text-white/80">Plan work like Linear. Track it like Jira. See it ship through GitHub.</p>
          <ul className="mt-8 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm text-white/90">
                <span className="rounded-lg bg-white/15 p-2"><Icon className="h-4 w-4" /></span><span className="pt-1.5">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} DevCollab</p>
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm"><Outlet /></div>
      </main>
    </div>
  );
}
