import { cn } from "@/lib/utils";
import { initials } from "@/utils/formatters";

const PALETTE = ["bg-indigo-500", "bg-violet-500", "bg-pink-500", "bg-rose-500", "bg-orange-500", "bg-amber-500", "bg-emerald-500", "bg-teal-500", "bg-sky-500"];
const colorFor = (s: string) => PALETTE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

export function Avatar({ name, src, className }: { name?: string | null; src?: string | null; className?: string }) {
  const label = name || "?";
  if (src) return <img src={src} alt={label} className={cn("h-7 w-7 rounded-full object-cover", className)} />;
  return (
    <span title={label} className={cn("inline-flex h-7 w-7 shrink-0 select-none items-center justify-center rounded-full text-[11px] font-semibold text-white", colorFor(label), className)}>
      {initials(label)}
    </span>
  );
}
