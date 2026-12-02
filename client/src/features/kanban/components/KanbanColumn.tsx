import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus } from "lucide-react";
import { DraggableIssue } from "./DraggableIssue";
import { cn } from "@/lib/utils";
import { STATUS_META } from "@/utils/constants";
import type { Issue, IssueStatus } from "@/types/issue.types";

export function KanbanColumn({ status, issues, projectKey, canEdit, onOpen, onAdd }: {
  status: IssueStatus; issues: Issue[]; projectKey: string; canEdit: boolean; onOpen: (id: string) => void; onAdd: (status: IssueStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status, disabled: !canEdit });
  const meta = STATUS_META[status];
  return (
    <section className={cn("flex w-72 shrink-0 flex-col rounded-xl bg-muted/50 transition-colors lg:w-auto lg:flex-1", isOver && "bg-accent/60")} aria-label={meta.label}>
      <header className="flex items-center justify-between px-3 py-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold"><span className={cn("h-2 w-2 rounded-full", meta.dot)} />{meta.label}<span className="rounded-full bg-background px-1.5 text-xs font-medium text-muted-foreground">{issues.length}</span></div>
        {canEdit && <button onClick={() => onAdd(status)} className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground" aria-label={`Add issue to ${meta.label}`}><Plus className="h-4 w-4" /></button>}
      </header>
      <div ref={setNodeRef} className="scroll-thin flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        <SortableContext items={issues.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          {issues.map((i) => <DraggableIssue key={i.id} issue={i} projectKey={projectKey} disabled={!canEdit} onOpen={onOpen} />)}
        </SortableContext>
        {issues.length === 0 && <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-xs text-muted-foreground">No issues</div>}
      </div>
    </section>
  );
}
