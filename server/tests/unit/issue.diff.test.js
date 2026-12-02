const { diffIssue } = require('../../src/modules/issues/issue.diff');
const existing = {
  title: 'A', description: null, status: 'TODO', priority: 'MEDIUM', position: 1, dueDate: new Date('2026-12-31T00:00:00Z'),
  assigneeId: 'u1', labels: [{ labelId: 'l1' }, { labelId: 'l2' }],
};

describe('diffIssue', () => {
  test('a full-form save with no real change is a no-op', () => {
    const d = diffIssue(existing, { title: 'A', description: null, status: 'TODO', priority: 'MEDIUM', dueDate: new Date('2026-12-31T00:00:00Z'), assigneeId: 'u1', labelIds: ['l2', 'l1'] });
    expect(d.hasChanges).toBe(false);
    expect(d.patch).toEqual({});
  });
  test('records only the fields that changed, with before/after', () => {
    const d = diffIssue(existing, { title: 'B', priority: 'HIGH', dueDate: null });
    expect(d.fields).toEqual(['title', 'priority', 'dueDate']);
    expect(d.changes.priority).toEqual({ from: 'MEDIUM', to: 'HIGH' });
    expect(d.changes.dueDate).toEqual({ from: '2026-12-31T00:00:00.000Z', to: null });
    expect(d.patch).toEqual({ title: 'B', priority: 'HIGH', dueDate: null });
  });
  test('description is flagged but never copied into the log', () => {
    const d = diffIssue(existing, { description: 'secret text' });
    expect(d.changes.description).toEqual({ changed: true });
    expect(JSON.stringify(d.changes)).not.toContain('secret');
  });
  test('status, assignee and position are reported separately from "fields"', () => {
    const d = diffIssue(existing, { status: 'DONE', assigneeId: null, position: 3 });
    expect(d.statusChange).toEqual({ from: 'TODO', to: 'DONE' });
    expect(d.assigneeChange).toEqual({ from: 'u1', to: null });
    expect(d.positionChange).toBe(true);
    expect(d.fields).toEqual([]);
    expect(d.hasChanges).toBe(true);
  });
  test('label diff lists added and removed ids', () => {
    const d = diffIssue(existing, { labelIds: ['l2', 'l3'] });
    expect(d.labelsChange).toEqual({ added: ['l3'], removed: ['l1'] });
    expect(d.fields).toEqual(['labels']);
  });
  test('same position is not a change', () => {
    expect(diffIssue(existing, { position: 1 }).hasChanges).toBe(false);
  });
});
