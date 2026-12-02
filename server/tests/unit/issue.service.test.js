const { createFake } = require('../helpers/fakeIssuesPrisma');

let mockDb;
const mockCache = { del: jest.fn(), get: jest.fn(), set: jest.fn() };
const mockEmit = jest.fn();
const mockNotify = jest.fn();
jest.mock('../../src/infrastructure/database/prisma', () => new Proxy({}, { get: (_t, k) => mockDb[k] }));
jest.mock('../../src/infrastructure/cache/cache.service', () => mockCache);
jest.mock('../../src/infrastructure/sockets/socket', () => ({ emitToOrg: (...a) => mockEmit(...a) }));
jest.mock('../../src/modules/notifications/notification.service', () => ({ notify: (...a) => mockNotify(...a) }));
jest.mock('../../src/config/logger', () => ({ warn: () => {}, error: () => {}, info: () => {} }));

const service = require('../../src/modules/issues/issue.service');

const org = { id: 'o1' };
const projectA = { id: 'pA', key: 'DEV', status: 'ACTIVE' };
const projectB = { id: 'pB', key: 'WEB', status: 'ACTIVE' };

beforeEach(() => {
  mockDb = createFake();
  mockDb.db.projects.push({ id: 'pA', organizationId: 'o1', key: 'DEV', issueCounter: 0, status: 'ACTIVE' }, { id: 'pB', organizationId: 'o1', key: 'WEB', issueCounter: 0, status: 'ACTIVE' }, { id: 'pX', organizationId: 'o2', key: 'EVL', issueCounter: 0, status: 'ACTIVE' });
  mockDb.db.memberships.push({ userId: 'u1', organizationId: 'o1', role: 'MEMBER' }, { userId: 'u2', organizationId: 'o1', role: 'MEMBER' }, { userId: 'u9', organizationId: 'o2', role: 'OWNER' });
  mockDb.db.labels.push({ id: 'l1', organizationId: 'o1' }, { id: 'l2', organizationId: 'o1' }, { id: 'l9', organizationId: 'o2' });
  mockCache.del.mockReset(); mockEmit.mockReset(); mockNotify.mockReset(); mockNotify.mockResolvedValue(undefined);
});

const make = (data = {}, project = projectA, user = 'u1') => service.create(org, project, user, { title: 'T', ...data });
const acts = (action) => mockDb.db.activities.filter((a) => !action || a.action === action);

describe('create', () => {
  test('numbers issues per project, starting at 1, and returns the key', async () => {
    const a1 = await make(); const a2 = await make(); const b1 = await make({}, projectB);
    expect([a1.key, a2.key, b1.key]).toEqual(['DEV-1', 'DEV-2', 'WEB-1']);
    expect([a1.number, a2.number, b1.number]).toEqual([1, 2, 1]);
  });
  test('concurrent creates never reuse a number', async () => {
    const created = await Promise.all([make(), make(), make(), make()]);
    expect(created.map((i) => i.number).sort()).toEqual([1, 2, 3, 4]);
  });
  test('reporter is the caller; body cannot choose it', async () => {
    const i = await service.create(org, projectA, 'u1', { title: 'T', reporterId: 'u2' });
    expect(i.reporterId).toBe('u1');
  });
  test('appends to the bottom of its column', async () => {
    const a = await make(); const b = await make(); const c = await make({ status: 'DONE' });
    expect([a.position, b.position, c.position]).toEqual([1, 2, 1]);
    expect(c.completedAt).toBeTruthy();
  });
  test('rejects assignee from another organization, and non-members', async () => {
    await expect(make({ assigneeId: 'u9' })).rejects.toMatchObject({ status: 400 });
    await expect(make({ assigneeId: 'ghost' })).rejects.toMatchObject({ status: 400 });
    expect(mockDb.db.issues).toHaveLength(0);
  });
  test('rejects labels from another organization', async () => {
    await expect(make({ labelIds: ['l1', 'l9'] })).rejects.toMatchObject({ status: 400, message: 'Invalid label' });
    const ok = await make({ labelIds: ['l1', 'l2'] });
    expect(ok.labels).toHaveLength(2);
  });
  test('a caller who is not a member of the org cannot be a reporter', async () => {
    await expect(make({}, projectA, 'u9')).rejects.toMatchObject({ status: 403 });
  });
  test('archived projects reject new issues', async () => {
    await expect(make({}, { ...projectA, status: 'ARCHIVED' })).rejects.toMatchObject({ status: 409 });
  });
  test('a project from another tenant cannot receive issues (P2025 -> 404 via error handler)', async () => {
    await expect(service.create(org, { id: 'pX', key: 'EVL', status: 'ACTIVE' }, 'u1', { title: 'T' })).rejects.toMatchObject({ code: 'P2025' });
    expect(mockDb.db.issues).toHaveLength(0);
  });
  test('records CREATED activity with key/title; notifies assignee; emits; clears analytics cache', async () => {
    const i = await make({ assigneeId: 'u2' });
    expect(acts('CREATED')).toHaveLength(1);
    expect(acts('CREATED')[0]).toMatchObject({ organizationId: 'o1', actorId: 'u1', entityType: 'ISSUE', entityId: i.id, metadata: { title: 'T', key: 'DEV-1', projectId: 'pA' } });
    expect(mockNotify).toHaveBeenCalledWith('u2', 'ISSUE_ASSIGNED', expect.objectContaining({ issueId: i.id, key: 'DEV-1' }));
    expect(mockEmit).toHaveBeenCalled();
    expect(mockCache.del).toHaveBeenCalledWith('analytics:o1');
  });
  test('no notification when assigning to yourself', async () => {
    await make({ assigneeId: 'u1' });
    expect(mockNotify).toHaveBeenCalledTimes(0);
  });
  test('failed activity write rolls the issue and the counter back', async () => {
    const orig = mockDb.activity.create; mockDb.activity.create = async () => { throw new Error('boom'); };
    await expect(make()).rejects.toMatchObject({ message: 'boom' });
    expect(mockDb.db.issues).toHaveLength(0);
    expect(mockDb.db.projects.find((p) => p.id === 'pA').issueCounter).toBe(0);
    mockDb.activity.create = orig;
    expect((await make()).key).toBe('DEV-1');
  });
  test('socket/notification/cache failures after commit do not fail the request', async () => {
    mockNotify.mockRejectedValue(new Error('smtp down')); mockCache.del.mockImplementation(() => { throw new Error('redis down'); });
    const i = await make({ assigneeId: 'u2' });
    expect(i.key).toBe('DEV-1');
    expect(mockDb.db.issues).toHaveLength(1);
  });
});

describe('get', () => {
  test('returns key and is tenant scoped', async () => {
    const i = await make();
    expect((await service.get('o1', i.id)).key).toBe('DEV-1');
    await expect(service.get('o2', i.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('update: status workflow', () => {
  test('DONE sets completedAt and logs COMPLETED; leaving DONE clears it and flags reopen', async () => {
    const i = await make();
    const done = await service.update(org, 'u2', i.id, { status: 'DONE' });
    expect(done.completedAt).toBeTruthy();
    expect(acts('COMPLETED')[0]).toMatchObject({ actorId: 'u2', metadata: { from: 'TODO', to: 'DONE', key: 'DEV-1' } });
    const reopened = await service.update(org, 'u2', i.id, { status: 'IN_PROGRESS' });
    expect(reopened.completedAt).toBeNull();
    expect(acts('STATUS_CHANGED')[0].metadata).toMatchObject({ from: 'DONE', to: 'IN_PROGRESS', reopened: true });
  });
  test('invalid transition is refused with 409 and changes nothing', async () => {
    const i = await make({ status: 'DONE' });
    const before = acts().length;
    await expect(service.update(org, 'u1', i.id, { status: 'IN_REVIEW' })).rejects.toMatchObject({ status: 409, code: 'INVALID_STATUS_TRANSITION' });
    expect(mockDb.db.issues[0].status).toBe('DONE');
    expect(acts()).toHaveLength(before);
  });
  test('changing column without a position appends to the bottom of that column', async () => {
    const a = await make(); await make({ status: 'IN_PROGRESS' }); const c = await make({ status: 'IN_PROGRESS' });
    const moved = await service.update(org, 'u1', a.id, { status: 'IN_PROGRESS' });
    expect(moved.position).toBe(c.position + 1);
  });
  test('explicit position from a drag is stored as given', async () => {
    const a = await make(); const b = await make(); const c = await make();
    const r = await service.update(org, 'u1', c.id, { position: 1.5 });
    expect(r.position).toBe(1.5);
    expect(mockDb.db.issues.find((x) => x.id === a.id).position).toBe(1);
    expect(mockDb.db.issues.find((x) => x.id === b.id).position).toBe(2);
    expect(acts('STATUS_CHANGED')).toHaveLength(0); // pure reorder is not logged
    expect(acts('UPDATED')).toHaveLength(0);
  });
});

describe('update: kanban order persistence', () => {
  test('colliding positions renumber the column, preserving order, and signal a reorder', async () => {
    const a = await make(); const b = await make(); const c = await make(); // positions 1,2,3
    await service.update(org, 'u1', c.id, { position: 2 }); // lands exactly on b
    const col = mockDb.db.issues.filter((i) => i.status === 'TODO').sort((x, y) => x.position - y.position || (x.id < y.id ? -1 : 1));
    expect(col.map((i) => i.position)).toEqual([1, 2, 3]); // distinct again
    expect(new Set(col.map((i) => i.position)).size).toBe(3);
    expect(col[0].id).toBe(a.id);
    expect(mockEmit).toHaveBeenCalledWith('o1', expect.anything(), expect.objectContaining({ reordered: true, id: c.id }));
  });
  test('survives 60 successive bisections between two cards: positions stay distinct and order never flips', async () => {
    const a = await make(); const b = await make(); const moving = await make(); // 1, 2, 3
    const pos = (id) => mockDb.db.issues.find((i) => i.id === id).position;
    await service.update(org, 'u1', moving.id, { position: 1.5 }); // between a and b
    for (let n = 0; n < 60; n++) {
      // drag the card to the midpoint between a and its current slot (what the client's fractional indexing does)
      await service.update(org, 'u1', moving.id, { position: (pos(a.id) + pos(moving.id)) / 2 });
      const col = mockDb.db.issues.filter((i) => i.status === 'TODO');
      expect(new Set(col.map((i) => i.position)).size).toBe(3);
      expect([...col].sort((x, y) => x.position - y.position).map((i) => i.id)).toEqual([a.id, moving.id, b.id]);
    }
  });
  test('position survives a reload: a fresh read returns the persisted order', async () => {
    const a = await make(); const b = await make();
    await service.update(org, 'u1', b.id, { position: 0.5 });
    const { items } = { items: mockDb.db.issues.filter((i) => i.status === 'TODO').sort((x, y) => x.position - y.position) };
    expect(items.map((i) => i.id)).toEqual([b.id, a.id]);
  });
});

describe('update: fields, activity accuracy and tenancy', () => {
  test('logs only what really changed (full-form save of an unchanged issue writes nothing)', async () => {
    const i = await make({ priority: 'HIGH', labelIds: ['l1'] });
    const before = acts().length;
    const same = await service.update(org, 'u1', i.id, { title: 'T', description: null, status: 'TODO', priority: 'HIGH', dueDate: null, assigneeId: null, labelIds: ['l1'] });
    expect(same.key).toBe('DEV-1');
    expect(acts()).toHaveLength(before);
    expect(mockEmit.mock.calls.filter((c) => c[1] !== undefined)).toHaveLength(1); // only the create event
  });
  test('UPDATED activity lists changed fields with before/after, plus label changes', async () => {
    const i = await make({ labelIds: ['l1'] });
    await service.update(org, 'u1', i.id, { priority: 'URGENT', title: 'New', labelIds: ['l2'] });
    const a = acts('UPDATED');
    expect(a).toHaveLength(1);
    expect(a[0].metadata.fields).toEqual(['title', 'priority', 'labels']);
    expect(a[0].metadata.changes.priority).toEqual({ from: 'MEDIUM', to: 'URGENT' });
    expect(a[0].metadata.changes.labels).toEqual({ added: ['l2'], removed: ['l1'] });
  });
  test('assignment is validated, logged and notified; unassign logs too', async () => {
    const i = await make();
    await expect(service.update(org, 'u1', i.id, { assigneeId: 'u9' })).rejects.toMatchObject({ status: 400 });
    await service.update(org, 'u1', i.id, { assigneeId: 'u2' });
    expect(acts('ASSIGNED')[0].metadata).toMatchObject({ from: null, to: 'u2' });
    expect(mockNotify).toHaveBeenCalledWith('u2', 'ISSUE_ASSIGNED', expect.objectContaining({ key: 'DEV-1' }));
    await service.update(org, 'u1', i.id, { assigneeId: null });
    expect(acts('ASSIGNED')[1].metadata).toMatchObject({ from: 'u2', to: null });
  });
  test('due date set and cleared', async () => {
    const i = await make();
    const r = await service.update(org, 'u1', i.id, { dueDate: new Date('2026-12-31T00:00:00Z') });
    expect(r.dueDate.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect((await service.update(org, 'u1', i.id, { dueDate: null })).dueDate).toBeNull();
  });
  test('another organization cannot update the issue and no activity is written', async () => {
    const i = await make();
    const before = acts().length;
    await expect(service.update({ id: 'o2' }, 'u9', i.id, { title: 'hax' })).rejects.toMatchObject({ status: 404 });
    expect(mockDb.db.issues[0].title).toBe('T');
    expect(acts()).toHaveLength(before);
  });
  test('failed activity write rolls the update back', async () => {
    const i = await make();
    mockDb.activity.create = async () => { throw new Error('boom'); };
    await expect(service.update(org, 'u1', i.id, { title: 'Changed' })).rejects.toMatchObject({ message: 'boom' });
    expect(mockDb.db.issues[0].title).toBe('T');
  });
  test('update clears the analytics cache', async () => {
    const i = await make(); mockCache.del.mockReset();
    await service.update(org, 'u1', i.id, { priority: 'LOW' });
    expect(mockCache.del).toHaveBeenCalledWith('analytics:o1');
  });
});

describe('remove', () => {
  test('reporter or admin may delete; other members and viewers may not', async () => {
    const i = await make();
    await expect(service.remove(org, { id: 'u2', role: 'MEMBER' }, i.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.remove(org, { id: 'u2', role: 'VIEWER' }, i.id)).rejects.toMatchObject({ status: 403 });
    expect(mockDb.db.issues).toHaveLength(1);
    await service.remove(org, { id: 'u2', role: 'ADMIN' }, i.id);
    expect(mockDb.db.issues).toHaveLength(0);
    const j = await make();
    await service.remove(org, { id: 'u1', role: 'MEMBER' }, j.id);
    expect(mockDb.db.issues).toHaveLength(0);
  });
  test('logs DELETED with title/key and clears cache; 404 for unknown or other-tenant issues', async () => {
    const i = await make({ title: 'Gone' });
    await expect(service.remove({ id: 'o2' }, { id: 'u9', role: 'OWNER' }, i.id)).rejects.toMatchObject({ status: 404 });
    expect(mockDb.db.issues).toHaveLength(1);
    await service.remove(org, { id: 'u1', role: 'OWNER' }, i.id);
    expect(acts('DELETED')[0]).toMatchObject({ entityId: i.id, metadata: { title: 'Gone', key: 'DEV-1' } });
    expect(mockCache.del).toHaveBeenCalledWith('analytics:o1');
    await expect(service.remove(org, { id: 'u1', role: 'OWNER' }, i.id)).rejects.toMatchObject({ status: 404 });
  });
  test('numbers are not reused after a delete', async () => {
    const a = await make(); await service.remove(org, { id: 'u1', role: 'OWNER' }, a.id);
    expect((await make()).key).toBe('DEV-2');
  });
});

describe('archived projects are read-only for update and delete', () => {
  const archive = (id = 'pA') => { mockDb.db.projects.find((p) => p.id === id).status = 'ARCHIVED'; };

  test('active project: update succeeds', async () => {
    const i = await make();
    const r = await service.update(org, 'u1', i.id, { title: 'Renamed' });
    expect(r.title).toBe('Renamed');
  });
  test('active project: delete succeeds', async () => {
    const i = await make();
    await service.remove(org, { id: 'u1', role: 'MEMBER' }, i.id);
    expect(mockDb.db.issues).toHaveLength(0);
  });
  test('archived project: update is rejected with 409 and nothing changes', async () => {
    const i = await make();
    archive();
    const before = acts().length;
    await expect(service.update(org, 'u1', i.id, { title: 'Hacked', status: 'DONE' })).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(mockDb.db.issues[0].title).toBe('T');
    expect(mockDb.db.issues[0].status).toBe('TODO');
    expect(acts()).toHaveLength(before);
  });
  test('archived project: delete is rejected with 409 and the issue stays', async () => {
    const i = await make();
    archive();
    await expect(service.remove(org, { id: 'u1', role: 'OWNER' }, i.id)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(mockDb.db.issues).toHaveLength(1);
    expect(acts('DELETED')).toHaveLength(0);
  });
  test('uses the issue\'s real project: a client-supplied projectId cannot bypass the check', async () => {
    const i = await make(); // lives in pA
    archive('pA'); // pB stays active
    await expect(service.update(org, 'u1', i.id, { title: 'x', projectId: 'pB' })).rejects.toMatchObject({ status: 409 });
  });
  test('archiving one project does not block issues in another active project', async () => {
    const a = await make(); const b = await make({}, projectB);
    archive('pA');
    expect((await service.update(org, 'u1', b.id, { title: 'ok' })).title).toBe('ok');
    await expect(service.update(org, 'u1', a.id, { title: 'no' })).rejects.toMatchObject({ status: 409 });
  });
});
