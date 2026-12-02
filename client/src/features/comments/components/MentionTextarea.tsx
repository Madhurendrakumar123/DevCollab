import { useRef, useState, type KeyboardEvent } from "react";
import { Textarea } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import type { Member } from "@/types/user.types";

/** Textarea with an @-mention picker. Shows plain "@Name"; the caller encodes to @[id] on submit. */
export function MentionTextarea({ value, onChange, members, onSubmit, placeholder, rows = 3, autoFocus }: {
  value: string; onChange: (v: string) => void; members: Member[]; onSubmit?: () => void; placeholder?: string; rows?: number; autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const matches = query === null ? [] : members.filter((m) => m.user.name.toLowerCase().includes(query)).slice(0, 5);

  const handleChange = (v: string, caret: number) => {
    onChange(v);
    const m = /(^|\s)@([\w.-]*)$/.exec(v.slice(0, caret));
    setQuery(m ? m[2].toLowerCase() : null);
    setActive(0);
  };

  const pick = (m: Member) => {
    const caret = ref.current?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([\w.-]*)$/, `@${m.user.name} `);
    const next = before + value.slice(caret);
    onChange(next);
    setQuery(null);
    requestAnimationFrame(() => { ref.current?.focus(); ref.current?.setSelectionRange(before.length, before.length); });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (matches.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % matches.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); return; }
      if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") { e.preventDefault(); pick(matches[Math.min(active, matches.length - 1)]); return; }
    }
    if (e.key === "Escape") setQuery(null);
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSubmit?.(); }
  };

  return (
    <div className="relative">
      <Textarea ref={ref} aria-autocomplete="list" rows={rows} autoFocus={autoFocus} value={value} placeholder={placeholder} onKeyDown={onKeyDown} onChange={(e) => handleChange(e.target.value, e.target.selectionStart)} />
      {matches.length > 0 && (
        <ul className="absolute z-20 mt-1 w-64 rounded-lg border bg-card p-1 shadow-lg" role="listbox">
          {matches.map((m, i) => (
            <li key={m.userId} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(m); }} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent ${i === active ? "bg-accent" : ""}`}>
                <Avatar name={m.user.name} src={m.user.avatarUrl} className="h-5 w-5 text-[9px]" /><span className="truncate">{m.user.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
