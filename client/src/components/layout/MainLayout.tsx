import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { MailWarning, X } from "lucide-react";
import { AppSidebar } from "./AppSidebar";
import { Topbar } from "./Topbar";
import { useOrg } from "@/hooks/useOrg";
import { useSocket } from "@/hooks/useSocket";
import { useAuth } from "@/hooks/useAuth";

export function MainLayout() {
  const { orgId } = useOrg();
  const { user } = useAuth();
  const { connected } = useSocket(orgId);
  const [drawer, setDrawer] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(false);

  // Mobile drawer: Escape closes it and the page behind it does not scroll.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
  }, [drawer]);

  return (
    <div className="flex min-h-screen">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground">Skip to content</a>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r bg-card/40 lg:block"><AppSidebar /></aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} />
          <aside role="dialog" aria-label="Navigation menu" className="absolute left-0 top-0 h-full w-72 border-r bg-background shadow-xl">
            <button autoFocus className="absolute right-3 top-3 rounded text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setDrawer(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            <AppSidebar onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setDrawer(true)} live={connected} />
        {user && !user.emailVerified && !bannerHidden && (
          <div className="flex items-center gap-2 border-b bg-amber-500/10 px-4 py-2 text-sm text-amber-700 dark:text-amber-300">
            <MailWarning className="h-4 w-4 shrink-0" />
            <span className="flex-1">Please verify your email address — we sent you a link when you signed up.</span>
            <button onClick={() => setBannerHidden(true)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 focus:outline-none sm:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  );
}
