import { useMemo, useState } from "react";
import { closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { KanbanColumn } from "./KanbanColumn";
import { IssueCard } from "@/features/issues/components/IssueCard";
import { groupByStatus, resolveDrop } from "../kanbanUtils";
import { STATUS_ORDER } from "@/utils/constants";
import type { Issue, IssueStatus } from "@/types/issue.types";

export function KanbanBoard({ issues, projectKey, canEdit, onMove, onOpen, onAdd }: {
  issues: Issue[]; projectKey: string; canEdit: boolean;
  onMove: (issueId: string, status: IssueStatus, position: number) => void;
  onOpen: (issueId: string) => void; onAdd: (status: IssueStatus) => void;
}) {
  // Mouse: small distance threshold so a plain click still opens the issue.
  // Touch: long-press to pick a card up, so swiping still scrolls the board horizontally on phones.
  // Keyboard: Space picks up / drops. Enter is left free so DraggableIssue can use it to open the issue.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter", "Tab"] },
    }),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const columns = useMemo(() => groupByStatus(issues), [issues]);
  const active = activeId ? issues.find((i) => i.id === activeId) : undefined;

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (!e.over) return;
    const result = resolveDrop(issues, String(e.active.id), String(e.over.id));
    if (result) onMove(String(e.active.id), result.status, result.position);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="scroll-thin flex gap-3 overflow-x-auto pb-2 lg:min-h-[28rem]">
        {STATUS_ORDER.map((s) => <KanbanColumn key={s} status={s} issues={columns[s]} projectKey={projectKey} canEdit={canEdit} onOpen={onOpen} onAdd={onAdd} />)}
      </div>
      <DragOverlay>{active ? <IssueCard issue={active} projectKey={projectKey} dragging /> : null}</DragOverlay>
    </DndContext>
  );
}
