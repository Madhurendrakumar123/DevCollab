const mockPrisma = { activity: { create: jest.fn(), findMany: jest.fn() } };
jest.mock('../../src/infrastructure/database/prisma', () => mockPrisma);
const service = require('../../src/modules/activity/activity.service');
const v = require('../../src/modules/activity/activity.validation');

beforeEach(() => { mockPrisma.activity.create.mockReset(); mockPrisma.activity.findMany.mockReset(); mockPrisma.activity.findMany.mockResolvedValue([]); });

describe('record', () => {
  test('writes through the given transaction client when provided', async () => {
    const tx = { activity: { create: jest.fn().mockResolvedValue({ id: 'a1' }) } };
    await service.record({ organizationId: 'o1', actorId: 'u1', entityType: 'ISSUE', entityId: 'i1', action: 'CREATED', metadata: { title: 'x' } }, tx);
    expect(tx.activity.create).toHaveBeenCalledWith({ data: { organizationId: 'o1', actorId: 'u1', entityType: 'ISSUE', entityId: 'i1', action: 'CREATED', metadata: { title: 'x' } } });
    expect(mockPrisma.activity.create).toHaveBeenCalledTimes(0);
  });
  test('system events have a null actor', async () => {
    mockPrisma.activity.create.mockResolvedValue({});
    await service.record({ organizationId: 'o1', entityType: 'ISSUE', entityId: 'i1', action: 'PR_LINKED' });
    expect(mockPrisma.activity.create.mock.calls[0][0].data.actorId).toBeNull();
  });
  test('refuses incomplete entries instead of writing junk', () => {
    expect(() => service.record({ organizationId: 'o1', entityType: 'ISSUE', action: 'X' })).toThrow('required');
    expect(() => service.record({ entityType: 'ISSUE', entityId: 'i', action: 'X' })).toThrow('required');
  });
});

describe('list', () => {
  test('is always scoped to the organization, newest first with a stable tie-break', async () => {
    await service.list('o1', { entityType: 'ISSUE', entityId: 'i1', actorId: 'u1', action: 'CREATED', skip: 0, take: 20 });
    const arg = mockPrisma.activity.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ organizationId: 'o1', entityType: 'ISSUE', entityId: 'i1', actorId: 'u1', action: 'CREATED' });
    expect(arg.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(arg.take).toBe(20);
  });
  test('no filters -> only the organization', async () => {
    await service.list('o1', { skip: 0, take: 20 });
    expect(mockPrisma.activity.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'o1' });
  });
});

describe('query validation', () => {
  test('normalises entityType/action and bounds paging', () => {
    const r = v.list.query.safeParse({ entityType: 'issue', action: 'status_changed', limit: '50', page: '2' });
    expect(r.data).toMatchObject({ entityType: 'ISSUE', action: 'STATUS_CHANGED', limit: 50, page: 2 });
  });
  test('rejects array / oversized / malformed values that would otherwise reach Prisma', () => {
    expect(v.list.query.safeParse({ entityId: ['a', 'b'] }).success).toBe(false);
    expect(v.list.query.safeParse({ limit: '1000' }).success).toBe(false);
    expect(v.list.query.safeParse({ entityType: "ISSUE'; drop" }).success).toBe(false);
  });
});
