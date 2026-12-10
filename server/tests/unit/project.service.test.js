const mockRepo = {
  list: jest.fn(), count: jest.fn(), find: jest.fn(), doneCounts: jest.fn(), statusCounts: jest.fn(),
  create: jest.fn(), update: jest.fn(), remove: jest.fn(), members: jest.fn(),
  findMembership: jest.fn(), addMember: jest.fn(), removeMember: jest.fn(),
};
const mockActivity = { record: jest.fn() };
jest.mock('../../src/modules/projects/project.repository', () => mockRepo);
jest.mock('../../src/modules/activity/activity.service', () => mockActivity);
const service = require('../../src/modules/projects/project.service');

const org = { id: 'org1' };
const active = { id: 'p1', organizationId: 'org1', name: 'Platform', key: 'DEV', status: 'ACTIVE' };
const archived = { ...active, status: 'ARCHIVED' };
const actions = () => mockActivity.record.mock.calls.map(([a]) => a.action);

beforeEach(() => {
  Object.values(mockRepo).forEach((f) => f.mockReset());
  mockActivity.record.mockReset();
  mockRepo.doneCounts.mockResolvedValue([]);
});

describe('list', () => {
  test('without paging: scoped to the org, newest first, no count query, progress computed', async () => {
    mockRepo.list.mockResolvedValue([{ id: 'p1', _count: { issues: 4, members: 1 } }, { id: 'p2', _count: { issues: 0, members: 0 } }]);
    mockRepo.doneCounts.mockResolvedValue([{ projectId: 'p1', _count: 1 }]);
    const r = await service.list('org1', {}, null);
    expect(mockRepo.list).toHaveBeenCalledWith({ organizationId: 'org1' }, [{ createdAt: 'desc' }, { id: 'asc' }], {});
    expect(mockRepo.count).not.toHaveBeenCalled();
    expect(mockRepo.doneCounts).toHaveBeenCalledWith('org1', ['p1', 'p2']);
    expect(r.total).toBe(2);
    expect(r.items.map((p) => [p.progress, p.completedIssues])).toEqual([[25, 1], [0, 0]]);
  });
  test('filters, search, sort and paging are passed to the query', async () => {
    mockRepo.list.mockResolvedValue([]); mockRepo.count.mockResolvedValue(42);
    const r = await service.list('org1', { status: 'ARCHIVED', q: 'dev', sort: 'name' }, { skip: 20, take: 10 });
    expect(mockRepo.list).toHaveBeenCalledWith(
      { organizationId: 'org1', status: 'ARCHIVED', OR: [{ name: { contains: 'dev', mode: 'insensitive' } }, { key: { contains: 'dev', mode: 'insensitive' } }] },
      [{ name: 'asc' }, { id: 'asc' }], { skip: 20, take: 10 });
    expect(r.total).toBe(42);
  });
  test('deadline sort puts missing deadlines last', async () => {
    mockRepo.list.mockResolvedValue([]); mockRepo.count.mockResolvedValue(0);
    await service.list('org1', { sort: 'deadline', order: 'asc' }, { skip: 0, take: 5 });
    expect(mockRepo.list.mock.calls[0][1][0]).toEqual({ deadline: { sort: 'asc', nulls: 'last' } });
  });
});

describe('get', () => {
  test('returns counts, progress and per-status breakdown', async () => {
    mockRepo.find.mockResolvedValue({ ...active, _count: { issues: 4, members: 2 } });
    mockRepo.statusCounts.mockResolvedValue([{ status: 'DONE', _count: 1 }, { status: 'TODO', _count: 3 }]);
    const p = await service.get('org1', 'p1');
    expect(mockRepo.find).toHaveBeenCalledWith('org1', 'p1');
    expect(p.issuesByStatus).toEqual({ TODO: 3, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 1 });
    expect([p.progress, p.completedIssues]).toEqual([25, 1]);
  });
  test('404 when the project is not in this org', async () => {
    mockRepo.find.mockResolvedValue(null);
    await expect(service.get('org1', 'foreign')).rejects.toMatchObject({ status: 404 });
  });
});

describe('create', () => {
  test('always uses the caller org and records activity', async () => {
    mockRepo.create.mockResolvedValue({ ...active });
    await service.create(org, 'u1', { name: 'Platform', key: 'DEV', organizationId: 'evil' });
    expect(mockRepo.create).toHaveBeenCalledWith({ organizationId: 'org1', name: 'Platform', key: 'DEV', description: undefined, deadline: undefined });
    expect(actions()).toEqual(['CREATED']);
  });
  test('duplicate key -> 409 with a useful message, nothing logged', async () => {
    mockRepo.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.create(org, 'u1', { name: 'Platform', key: 'DEV' })).rejects.toMatchObject({ status: 409, message: expect.stringContaining('DEV') });
    expect(mockActivity.record).not.toHaveBeenCalled();
  });
  test('other errors are not swallowed', async () => {
    mockRepo.create.mockRejectedValue(new Error('db down'));
    await expect(service.create(org, 'u1', { name: 'Platform', key: 'DEV' })).rejects.toThrow('db down');
  });
});

describe('update / archive / restore', () => {
  test('field update is org-scoped and logged as UPDATED with the changed fields', async () => {
    mockRepo.update.mockResolvedValue({ ...active, name: 'New' });
    await service.update(org, 'u1', active, { name: 'New', description: null });
    expect(mockRepo.update).toHaveBeenCalledWith('org1', 'p1', { name: 'New', description: null });
    expect(mockActivity.record.mock.calls[0][0]).toMatchObject({ action: 'UPDATED', metadata: { fields: ['name', 'description'] } });
  });
  test('archiving logs ARCHIVED; restoring logs RESTORED', async () => {
    mockRepo.update.mockResolvedValue({ ...archived });
    await service.archive(org, 'u1', active);
    expect(mockRepo.update).toHaveBeenCalledWith('org1', 'p1', { status: 'ARCHIVED' });
    mockRepo.update.mockResolvedValue({ ...active });
    await service.restore(org, 'u1', archived);
    expect(actions()).toEqual(['ARCHIVED', 'RESTORED']);
  });
  test('archive/restore are idempotent: no write, no activity', async () => {
    expect(await service.archive(org, 'u1', archived)).toBe(archived);
    expect(await service.restore(org, 'u1', active)).toBe(active);
    expect(await service.update(org, 'u1', active, { status: 'ACTIVE' })).toBe(active);
    expect(mockRepo.update).not.toHaveBeenCalled();
    expect(mockActivity.record).not.toHaveBeenCalled();
  });
  test('archived project: field edits are refused (409) unless the same request restores it', async () => {
    await expect(service.update(org, 'u1', archived, { name: 'New' })).rejects.toMatchObject({ status: 409 });
    await expect(service.update(org, 'u1', archived, { name: 'New', status: 'ARCHIVED' })).rejects.toMatchObject({ status: 409 });
    expect(mockRepo.update).not.toHaveBeenCalled();
    mockRepo.update.mockResolvedValue({ ...active, name: 'New' });
    await service.update(org, 'u1', archived, { name: 'New', status: 'ACTIVE' });
    expect(mockRepo.update).toHaveBeenCalledWith('org1', 'p1', { name: 'New', status: 'ACTIVE' });
    expect(actions()).toEqual(['RESTORED', 'UPDATED']);
  });
});

describe('remove', () => {
  test('deletes within the org and logs DELETED', async () => {
    mockRepo.remove.mockResolvedValue({});
    await service.remove(org, 'u1', active);
    expect(mockRepo.remove).toHaveBeenCalledWith('org1', 'p1');
    expect(mockActivity.record.mock.calls[0][0]).toMatchObject({ action: 'DELETED', entityId: 'p1', metadata: { name: 'Platform', key: 'DEV' } });
  });
  test('nothing is logged when the delete fails', async () => {
    mockRepo.remove.mockRejectedValue(new Error('boom'));
    await expect(service.remove(org, 'u1', active)).rejects.toThrow('boom');
    expect(mockActivity.record).not.toHaveBeenCalled();
  });
});

describe('members', () => {
  test('list is org-scoped', async () => {
    mockRepo.members.mockResolvedValue([]);
    await service.members('org1', 'p1');
    expect(mockRepo.members).toHaveBeenCalledWith('org1', 'p1');
  });
  test('add: membership from another org is rejected', async () => {
    mockRepo.findMembership.mockResolvedValue(null);
    await expect(service.addMember(org, 'u1', active, 'm-foreign')).rejects.toMatchObject({ status: 400 });
    expect(mockRepo.findMembership).toHaveBeenCalledWith('org1', 'm-foreign');
    expect(mockRepo.addMember).not.toHaveBeenCalled();
  });
  test('add: ok, duplicate -> 409, archived -> 409 without touching the DB', async () => {
    mockRepo.findMembership.mockResolvedValue({ id: 'm1', userId: 'u2' });
    mockRepo.addMember.mockResolvedValue({ id: 'pm1' });
    await service.addMember(org, 'u1', active, 'm1');
    expect(mockRepo.addMember).toHaveBeenCalledWith('org1', 'p1', 'm1');
    mockRepo.addMember.mockRejectedValue({ code: 'P2002' });
    await expect(service.addMember(org, 'u1', active, 'm1')).rejects.toMatchObject({ status: 409 });
    mockRepo.findMembership.mockClear();
    await expect(service.addMember(org, 'u1', archived, 'm1')).rejects.toMatchObject({ status: 409 });
    expect(mockRepo.findMembership).not.toHaveBeenCalled();
  });
  test('remove: 404 when that member is not on the project; archived -> 409', async () => {
    mockRepo.removeMember.mockResolvedValue({ count: 0 });
    await expect(service.removeMember(org, 'u1', active, 'm9')).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.removeMember).toHaveBeenCalledWith('org1', 'p1', 'm9');
    await expect(service.removeMember(org, 'u1', archived, 'm9')).rejects.toMatchObject({ status: 409 });
    mockRepo.removeMember.mockResolvedValue({ count: 1 });
    await service.removeMember(org, 'u1', active, 'm1');
    expect(actions()).toEqual(['UPDATED']);
  });
});
