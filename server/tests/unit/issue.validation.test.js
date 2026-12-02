const v = require('../../src/modules/issues/issue.validation');
const ok = (schema, input) => schema.safeParse(input);

describe('create', () => {
  test('accepts the payload the web form sends', () => {
    const r = ok(v.create.body, { title: ' Fix it ', description: null, status: 'TODO', priority: 'MEDIUM', dueDate: '2026-12-31T00:00:00.000Z', assigneeId: null, labelIds: [] });
    expect(r.success).toBe(true);
    expect(r.data.title).toBe('Fix it');
    expect(r.data.dueDate).toBeInstanceOf(Date);
  });
  test('rejects blank title, bad enums, bad dates', () => {
    expect(ok(v.create.body, { title: '   ' }).success).toBe(false);
    expect(ok(v.create.body, { title: 'x', status: 'NOPE' }).success).toBe(false);
    expect(ok(v.create.body, { title: 'x', dueDate: 'tomorrow' }).success).toBe(false);
    expect(ok(v.create.body, { title: 'x', dueDate: '12345' }).success).toBe(false);
    expect(ok(v.create.body, { title: 'x', dueDate: '1999-01-01' }).success).toBe(false);
  });
  test('empty assignee id becomes null; duplicate labels are removed', () => {
    const r = ok(v.create.body, { title: 'x', assigneeId: '', labelIds: ['a', 'a', 'b'] });
    expect(r.data.assigneeId).toBeNull();
    expect(r.data.labelIds).toEqual(['a', 'b']);
  });
  test('client cannot inject reporter, organization or position', () => {
    const r = ok(v.create.body, { title: 'x', reporterId: 'u9', organizationId: 'o9', position: 5, number: 1 });
    expect(r.data).toEqual({ title: 'x' });
  });
});

describe('update', () => {
  test('requires at least one field', () => {
    expect(ok(v.update.body, {}).success).toBe(false);
    expect(ok(v.update.body, { priority: 'HIGH' }).success).toBe(true);
  });
  test('kanban move payload', () => {
    expect(ok(v.update.body, { status: 'DONE', position: 2.5 }).success).toBe(true);
    expect(ok(v.update.body, { position: NaN }).success).toBe(false);
    expect(ok(v.update.body, { position: 1e12 }).success).toBe(false);
    expect(ok(v.update.body, { position: 'abc' }).success).toBe(false);
  });
  test('status and priority cannot be nulled', () => {
    expect(ok(v.update.body, { status: null }).success).toBe(false);
    expect(ok(v.update.body, { dueDate: null, assigneeId: null, description: null }).success).toBe(true);
  });
});

describe('list query', () => {
  test('parses filters, sorting and paging', () => {
    const r = ok(v.list.query, { status: 'DONE', overdue: 'true', sort: 'dueDate', order: 'desc', page: '2', limit: '25', assigneeId: 'unassigned', dueBefore: '2026-12-31' });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ overdue: true, page: 2, limit: 25, sort: 'dueDate', order: 'desc', assigneeId: 'unassigned' });
    expect(r.data.dueBefore).toBeInstanceOf(Date);
  });
  test('rejects unknown sort, oversize page limit, array params', () => {
    expect(ok(v.list.query, { sort: 'password' }).success).toBe(false);
    expect(ok(v.list.query, { limit: '5000' }).success).toBe(false);
    expect(ok(v.list.query, { page: '0' }).success).toBe(false);
    expect(ok(v.list.query, { status: ['TODO', 'DONE'] }).success).toBe(false);
    expect(ok(v.list.query, { overdue: 'maybe' }).success).toBe(false);
  });
});
