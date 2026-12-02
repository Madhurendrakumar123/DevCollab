import { NavLink, useNavigate } from "react-router-dom";
import { BarChart3, Building2, Check, ChevronsUpDown, FolderKanban, Github, LayoutDashboard, ListChecks, Plus, Settings, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOrg } from "@/hooks/useOrg";
import { useAppSelector } from "@/app/store";
import { Popover } from "@/components/ui/popover";
import { Avatar } from "@/components/ui/avatar";
import { ROLE_LABEL } from "@/utils/constants";

export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { orgId, org, can } = useOrg();
  const orgs = useAppSelector((s) => s.organization.organizations);
  const navigate = useNavigate();
  const base = `/o/${orgId}`;
  const items = [
    { to: `${base}/dashboard`, label: "Dashboard", icon: LayoutDashboard },
    { to: `${base}/projects`, label: "Projects", icon: FolderKanban },
    { to: `${base}/issues`, label: "Issues", icon: ListChecks },
    { to: `${base}/analytics`, label: "Analytics", icon: BarChart3 },
    { to: `${base}/github`, label: "GitHub", icon: Github },
    { to: `${base}/members`, label: "Members", icon: Users },
    ...(can("ADMIN") ? [{ to: `${base}/settings`, label: "Settings", icon: Settings }] : []),
  ];

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center gap-2 px-2 pt-1 text-lg font-semibold"><img src="/logo.svg" alt="" className="h-7 w-7" />DevCollab</div>

      <Popover align="left" className="w-60" trigger={({ toggle }) => (
        <button onClick={toggle} className="flex w-full items-center gap-2 rounded-lg border bg-card p-2 text-left hover:bg-accent/50" aria-label="Switch organization">
          <Avatar name={org?.name} className="h-8 w-8 rounded-md" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{org?.name ?? "Organization"}</span><span className="block text-xs text-muted-foreground">{org ? ROLE_LABEL[org.role] : ""}</span></span>
          <ChevronsUpDown className="h-4 w-4 text-muted-foreground" />
        </button>
      )}>
        {(close) => (
          <div className="space-y-0.5">
            <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Organizations</p>
            {orgs.map((o) => (
              <button key={o.id} onClick={() => { close(); onNavigate?.(); navigate(`/o/${o.id}/dashboard`); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                <Building2 className="h-4 w-4 text-muted-foreground" /><span className="flex-1 truncate text-left">{o.name}</span>{o.id === orgId && <Check className="h-4 w-4 text-primary" />}
              </button>
            ))}
            <div className="my-1 border-t" />
            <button onClick={() => { close(); onNavigate?.(); navigate("/onboarding"); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"><Plus className="h-4 w-4" />Create organization</button>
          </div>
        )}
      </Popover>

      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {items.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            className={({ isActive }) => cn("flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors", isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
          >
            <Icon className="h-4 w-4" />{label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
