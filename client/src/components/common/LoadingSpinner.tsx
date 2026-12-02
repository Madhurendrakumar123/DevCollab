import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function LoadingSpinner({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={cn("flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground", className)} role="status">
      <Loader2 className="h-5 w-5 animate-spin" />
      {label && <span>{label}</span>}
    </div>
  );
}

export const FullPageSpinner = () => (
  <div className="flex h-full min-h-screen items-center justify-center"><LoadingSpinner label="Loading DevCollab…" /></div>
);
