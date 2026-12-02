import { LogOut, Menu, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { Avatar } from "@/components/ui/avatar";
import { useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/features/notifications/components/NotificationBell";

export function Topbar({ onMenu, live }: { onMenu: () => void; live: boolean }) {
  const { user, logout } = useAuth();
  const { dark, toggle } = useTheme();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu className="h-5 w-5" /></Button>
      <div className="flex-1" />
      <span className="mr-1 hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex" title={live ? "Real-time updates are on" : "Reconnecting…"}>
        <span className={cn("h-2 w-2 rounded-full", live ? "bg-emerald-500" : "bg-amber-500")} />{live ? "Live" : "Offline"}
      </span>
      <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
      <NotificationBell />
      <Popover trigger={({ toggle: t }) => (
        <button onClick={t} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Account menu"><Avatar name={user?.name} src={user?.avatarUrl} className="h-8 w-8" /></button>
      )}>
        {(close) => (
          <div>
            <div className="border-b px-3 py-2"><p className="truncate text-sm font-medium">{user?.name}</p><p className="truncate text-xs text-muted-foreground">{user?.email}</p></div>
            <button onClick={() => { close(); logout(); }} className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent"><LogOut className="h-4 w-4" />Sign out</button>
          </div>
        )}
      </Popover>
    </header>
  );
}
