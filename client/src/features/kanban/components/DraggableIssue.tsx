import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { IssueCard } from "@/features/issues/components/IssueCard";
import type { Issue } from "@/types/issue.types";

export function DraggableIssue({ issue, projectKey, disabled, onOpen }: { issue: Issue; projectKey: string; disabled: boolean; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: issue.id, disabled });
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    listeners?.onKeyDown?.(e); // keep dnd-kit's keyboard dragging (Space)
    // Enter opens the issue (keyboard equivalent of a click). Ignore it while dragging: there it means "drop".
    if (e.key === "Enter" && !isDragging && e.target === e.currentTarget) { e.preventDefault(); onOpen(issue.id); }
  };
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }} {...attributes} {...listeners} onKeyDown={onKeyDown}>
      <IssueCard issue={issue} projectKey={projectKey} onClick={() => onOpen(issue.id)} />
    </div>
  );
}
