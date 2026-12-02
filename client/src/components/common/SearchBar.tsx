import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/useDebounce";

/** Controlled-by-debounce search box: calls onSearch only after the user pauses typing. */
export function SearchBar({ value = "", onSearch, placeholder = "Search…", className }: { value?: string; onSearch: (q: string) => void; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value);
  const debounced = useDebounce(text, 350);
  useEffect(() => { if (debounced !== value) onSearch(debounced); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [debounced]);
  useEffect(() => { setText(value); }, [value]);
  return (
    <div className={`relative ${className ?? ""}`}>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="pl-8 pr-8" aria-label={placeholder} />
      {text && (
        <button type="button" onClick={() => setText("")} className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground" aria-label="Clear search">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
