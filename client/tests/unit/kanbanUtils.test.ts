import { describe, expect, it } from "vitest";
import { computePosition, groupByStatus, resolveDrop } from "../../src/features/kanban/kanbanUtils";
import type { Issue, IssueStatus } from "../../src/types/issue.types";

const mk = (id: string, status: IssueStatus, position: number): Issue => ({
  id, status, position, organizationId: "o", projectId: "p", number: 1, title: id, description: null, priority: "MEDIUM", dueDate: null,
  assigneeId: null, reporterId: "u", branchName: null, createdAt: "", updatedAt: "", completedAt: null, assignee: null,
  reporter: { id: "u", name: "U" }, labels: [], _count: { comments: 0, pullRequests: 0 },
});

describe("computePosition", () => {
  it("handles empty, first, last and middle", () => {
    expect(computePosition([], 0)).toBe(1);
    expect(computePosition([2, 4], 0)).toBe(1);
    expect(computePosition([2, 4], 2)).toBe(5);
    expect(computePosition([2, 4], 1)).toBe(3);
  });
});

describe("groupByStatus", () => {
  it("orders each column by position", () => {
    const g = groupByStatus([mk("b", "TODO", 2), mk("a", "TODO", 1), mk("c", "DONE", 1)]);
    expect(g.TODO.map((i) => i.id)).toEqual(["a", "b"]);
    expect(g.DONE).toHaveLength(1);
  });
});

describe("resolveDrop", () => {
  const issues = [mk("a", "TODO", 1), mk("b", "TODO", 2), mk("c", "TODO", 3), mk("d", "DONE", 1)];

  it("moves to another column when dropped on the column", () => {
    expect(resolveDrop(issues, "a", "IN_PROGRESS")).toEqual({ status: "IN_PROGRESS", position: 1 });
  });
  it("appends after existing cards when dropped on a non-empty column", () => {
    expect(resolveDrop(issues, "a", "DONE")).toEqual({ status: "DONE", position: 2 });
  });
  it("inserts before the card it is dropped on in another column", () => {
    expect(resolveDrop(issues, "a", "d")).toEqual({ status: "DONE", position: 0 });
  });
  it("reorders downwards within a column (lands after the target)", () => {
    expect(resolveDrop(issues, "a", "b")).toEqual({ status: "TODO", position: 2.5 });
  });
  it("reorders upwards within a column (lands before the target)", () => {
    expect(resolveDrop(issues, "c", "a")).toEqual({ status: "TODO", position: 0 });
  });
  it("returns null for no-ops and unknown ids", () => {
    expect(resolveDrop(issues, "a", "a")).toBeNull();
    expect(resolveDrop([mk("a", "TODO", 1)], "a", "TODO")).toBeNull();
    expect(resolveDrop(issues, "zzz", "b")).toBeNull();
  });
});
