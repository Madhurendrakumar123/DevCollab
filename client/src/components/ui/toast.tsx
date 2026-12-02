import { useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "success" | "error" | "info";
interface ToastItem { id: number; message: string; variant: Variant }

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function push(message: string, variant: Variant) {
  const id = nextId++;
  items = [...items, { id, message, variant }];
  emit();
  setTimeout(() => { items = items.filter((t) => t.id !== id); emit(); }, variant === "error" ? 6000 : 3500);
}

export const toast = {
  success: (m: string) => push(m, "success"),
  error: (m: string) => push(m, "error"),
  info: (m: string) => push(m, "info"),
};

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info };
const TONE = { success: "text-success", error: "text-destructive", info: "text-primary" };

export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {list.map((t) => {
        const Icon = ICON[t.variant];
        return (
          <div key={t.id} className="dc-toast pointer-events-auto flex items-start gap-2 rounded-lg border bg-card p-3 text-sm shadow-lg">
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", TONE[t.variant])} />
            <span>{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
