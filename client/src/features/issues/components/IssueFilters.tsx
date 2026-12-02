import { X } from "lucide-react";
import { SearchBar } from "@/components/common/SearchBar";
import { Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PRIORITY_META, PRIORITY_ORDER, STATUS_META, STATUS_ORDER } from "@/utils/constants";
import type { IssueFilterValues, IssuePriority, IssueStatus, Label } from "@/types/issue.types";
import type { Member } from "@/types/user.types";

export function IssueFilters({ values, onChange, members, labels, showStatus }: {
  values: IssueFilterValues; onChange: (v: IssueFilterValues) => void; members: Member[]; labels: Label[]; showStatus?: boolean;
}) {
  const set = <K extends keyof IssueFilterValues>(k: K, v: IssueFilterValues[K]) => onChange({ ...values, [k]: v });
  const active = Object.values(values).some(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchBar value={values.q ?? ""} onSearch={(q) => set("q", q)} placeholder="Search issues…" className="w-full sm:w-60" />
      {showStatus && (
        <Select className="w-auto" value={values.status ?? ""} onChange={(e) => set("status", e.target.value as IssueStatus | "")} aria-label="Status">
          <option value="">All statuses</option>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
        </Select>
      )}
      <Select className="w-auto" value={values.priority ?? ""} onChange={(e) => set("priority", e.target.value as IssuePriority | "")} aria-label="Priority">
        <option value="">All priorities</option>{PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
      </Select>
      <Select className="w-auto" value={values.assigneeId ?? ""} onChange={(e) => set("assigneeId", e.target.value)} aria-label="Assignee">
        <option value="">Anyone</option>{members.map((m) => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}
      </Select>
      <Select className="w-auto" value={values.labelId ?? ""} onChange={(e) => set("labelId", e.target.value)} aria-label="Label">
        <option value="">All labels</option>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </Select>
      {active && <Button variant="ghost" size="sm" onClick={() => onChange({})}><X className="h-3.5 w-3.5" />Clear</Button>}
    </div>
  );
}
