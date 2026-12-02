const { buildWhere, buildOrderBy } = require('../../src/modules/issues/issue.filters');
const NOW = new Date('2026-12-01T00:00:00Z');

describe('buildWhere', () => {
  test('always scoped to the organization, with no filters otherwise', () => {
    expect(buildWhere('o1', {})).toEqual({ organizationId: 'o1' });
  });
  test('route project beats a client-supplied projectId; org can never be overridden', () => {
    expect(buildWhere('o1', { projectId: 'evil' }, 'p1')).toEqual({ organizationId: 'o1', projectId: 'p1' });
    expect(buildWhere('o1', { projectId: 'p2' }).projectId).toBe('p2');
    expect(buildWhere('o1', { organizationId: 'o2' }).organizationId).toBe('o1');
  });
  test('combines filters with AND so conflicting keys cannot overwrite each other', () => {
    const w = buildWhere('o1', { status: 'DONE', overdue: true }, undefined, NOW);
    expect(w.AND).toEqual([{ status: 'DONE' }, { status: { not: 'DONE' }, dueDate: { lt: NOW } }]);
  });
  test('assigneeId=unassigned matches null', () => {
    expect(buildWhere('o1', { assigneeId: 'unassigned' }).AND).toEqual([{ assigneeId: null }]);
    expect(buildWhere('o1', { assigneeId: 'u1' }).AND).toEqual([{ assigneeId: 'u1' }]);
  });
  test('label, reporter, priority and due-date range', () => {
    const d1 = new Date('2026-01-01'); const d2 = new Date('2026-02-01');
    const w = buildWhere('o1', { labelId: 'l1', reporterId: 'u2', priority: 'HIGH', dueAfter: d1, dueBefore: d2 });
    expect(w.AND).toEqual(expect.arrayContaining([{ labels: { some: { labelId: 'l1' } } }, { reporterId: 'u2' }, { priority: 'HIGH' }, { dueDate: { gte: d1 } }, { dueDate: { lte: d2 } }]));
  });
  test('text search covers title and description', () => {
    const or = buildWhere('o1', { q: 'login' }).AND[0].OR;
    expect(or).toEqual([{ title: { contains: 'login', mode: 'insensitive' } }, { description: { contains: 'login', mode: 'insensitive' } }]);
  });
  test('a KEY-123 query also matches by project key and number', () => {
    const or = buildWhere('o1', { q: 'dev-12' }).AND[0].OR;
    expect(or).toContainEqual({ number: 12, project: { key: 'DEV' } });
    expect(buildWhere('o1', { q: 'UTF-8' }).AND[0].OR).toHaveLength(3); // looks like a key; harmless extra clause
    expect(buildWhere('o1', { q: 'fix login' }).AND[0].OR).toHaveLength(2);
  });
});

describe('buildOrderBy', () => {
  test('default is kanban order with a stable tie-break', () => {
    expect(buildOrderBy({})).toEqual([{ status: 'asc' }, { position: 'asc' }, { id: 'asc' }]);
    expect(buildOrderBy({ sort: 'position', order: 'desc' })[1]).toEqual({ position: 'desc' });
  });
  test('explicit sorts', () => {
    expect(buildOrderBy({ sort: 'priority', order: 'desc' })).toEqual([{ priority: 'desc' }, { id: 'asc' }]);
    expect(buildOrderBy({ sort: 'createdAt' })).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
  });
  test('due date sorts nulls last in both directions', () => {
    expect(buildOrderBy({ sort: 'dueDate', order: 'asc' })[0]).toEqual({ dueDate: { sort: 'asc', nulls: 'last' } });
    expect(buildOrderBy({ sort: 'dueDate', order: 'desc' })[0]).toEqual({ dueDate: { sort: 'desc', nulls: 'last' } });
  });
});
