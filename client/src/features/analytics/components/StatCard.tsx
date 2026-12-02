import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({ icon: Icon, label, value, hint, tone = "text-primary bg-primary/10" }: { icon: LucideIcon; label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <span className={cn("rounded-xl p-3", tone)}><Icon className="h-5 w-5" /></span>
      <div className="min-w-0"><p className="text-2xl font-semibold leading-none tracking-tight">{value}</p><p className="mt-1.5 truncate text-sm text-muted-foreground">{label}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
    </Card>
  );
}
