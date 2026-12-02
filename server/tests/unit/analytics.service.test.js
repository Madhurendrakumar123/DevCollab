const mockRepo = {};
const mockCache = { get: jest.fn(), set: jest.fn() };
jest.mock('../../src/modules/analytics/analytics.repository', () => mockRepo);
jest.mock('../../src/infrastructure/cache/cache.service', () => mockCache);
jest.mock('../../src/config/logger', () => ({ warn: () => {}, error: () => {} }));
const service = require('../../src/modules/analytics/analytics.service');

const NOW = new Date('2026-12-01T12:00:00Z');
function wire(over = {}) {
  Object.assign(mockRepo, {
    byStatus: jest.fn().mockResolvedValue([{ status: 'TODO', _count: 2 }, { status: 'IN_PROGRESS', _count: 1 }, { status: 'DONE', _count: 1 }]),
    openByPriority: jest.fn().mockResolvedValue([{ priority: 'HIGH', _count: 2 }, { priority: 'LOW', _count: 1 }]),
    workload: jest.fn().mockResolvedValue([{ assigneeId: 'u1', _count: 1 }, { assigneeId: 'u2', _count: 2 }]),
    users: jest.fn().mockResolvedValue([{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bob' }]),
    overdue: jest.fn().mockResolvedValue(1), dueSoon: jest.fn().mockResolvedValue(2), unassigned: jest.fn().mockResolvedValue(1),
    createdSince: jest.fn().mockResolvedValue([{ createdAt: new Date('2026-11-30T10:00:00Z') }, { createdAt: new Date('2026-11-05T10:00:00Z') }, { createdAt: new Date('2026-10-20T10:00:00Z') }]),
    completedSince: jest.fn().mockResolvedValue([{ createdAt: new Date('2026-11-28T00:00:00Z'), completedAt: new Date('2026-11-30T00:00:00Z') }]),
    openPRs: jest.fn().mockResolvedValue(3), projectCount: jest.fn().mockResolvedValue(2),
    projects: jest.fn().mockResolvedValue([{ id: 'pA', key: 'DEV', name: 'Dev', status: 'ACTIVE' }, { id: 'pB', key: 'WEB', name: 'Web', status: 'ACTIVE' }]),
    perProjectStatus: jest.fn().mockResolvedValue([{ projectId: 'pA', status: 'DONE', _count: 1 }, { projectId: 'pA', status: 'TODO', _count: 1 }, { projectId: 'pB', status: 'TODO', _count: 2 }]),
    perProjectOverdue: jest.fn().mockResolvedValue([{ projectId: 'pB', _count: 1 }]),
    findProject: jest.fn().mockResolvedValue({ id: 'pA', key: 'DEV', name: 'Dev', status: 'ACTIVE' }),
    ...over,
  });
  mockCache.get.mockReset(); mockCache.set.mockReset(); mockCache.get.mockResolvedValue(null);
}
beforeEach(() => wire());

describe('organization dashboard', () => {
  test('computes figures from repository data and keeps the legacy fields', async () => {
    const r = await service.dashboard('o1', NOW);
    expect(r).toMatchObject({
      activeProjects: 2, totalIssues: 4, byStatus: { TODO: 2, IN_PROGRESS: 1, IN_REVIEW: 0, DONE: 1 },
      pendingIssues: 3, completedIssues: 1, overdueIssues: 1, completionRate: 25, openPullRequests: 3,
      byPriority: { LOW: 1, MEDIUM: 0, HIGH: 2, URGENT: 0 }, dueSoonIssues: 2, unassignedIssues: 1,
      createdLast30Days: 2, completedLast30Days: 1, avgCycleTimeDays: 2,
    });
    expect(r.workload).toEqual([{ userId: 'u2', name: 'Bob', openIssues: 2 }, { userId: 'u1', name: 'Ann', openIssues: 1 }]);
    expect(r.throughput).toHaveLength(8);
    expect(r.throughput[7]).toEqual({ weekStart: '2026-11-30', created: 1, completed: 1 });
  });
  test('per-project breakdown', async () => {
    const r = await service.dashboard('o1', NOW);
    expect(r.projects).toEqual([
      { id: 'pA', key: 'DEV', name: 'Dev', status: 'ACTIVE', totalIssues: 2, openIssues: 1, completedIssues: 1, overdueIssues: 0, progress: 50 },
      { id: 'pB', key: 'WEB', name: 'Web', status: 'ACTIVE', totalIssues: 2, openIssues: 2, completedIssues: 0, overdueIssues: 1, progress: 0 },
    ]);
  });
  test('every query is scoped to the requesting organization', async () => {
    await service.dashboard('o1', NOW);
    expect(mockRepo.byStatus).toHaveBeenCalledWith({ organizationId: 'o1' });
    expect(mockRepo.workload).toHaveBeenCalledWith({ organizationId: 'o1' });
    expect(mockRepo.projects).toHaveBeenCalledWith('o1');
    expect(mockRepo.perProjectStatus).toHaveBeenCalledWith('o1');
  });
  test('empty organization yields zeros, not NaN', async () => {
    wire({ byStatus: jest.fn().mockResolvedValue([]), openByPriority: jest.fn().mockResolvedValue([]), workload: jest.fn().mockResolvedValue([]), createdSince: jest.fn().mockResolvedValue([]), completedSince: jest.fn().mockResolvedValue([]), projects: jest.fn().mockResolvedValue([]), perProjectStatus: jest.fn().mockResolvedValue([]), perProjectOverdue: jest.fn().mockResolvedValue([]) });
    const r = await service.dashboard('o1', NOW);
    expect(r).toMatchObject({ totalIssues: 0, completionRate: 0, avgCycleTimeDays: null, workload: [], projects: [] });
  });
  test('serves the cache hit without touching the database, and stores misses under analytics:<org>', async () => {
    mockCache.get.mockResolvedValue({ cached: true });
    expect(await service.dashboard('o1', NOW)).toEqual({ cached: true });
    expect(mockRepo.byStatus).toHaveBeenCalledTimes(0);
    mockCache.get.mockResolvedValue(null);
    await service.dashboard('o1', NOW);
    expect(mockCache.get).toHaveBeenCalledWith('analytics:o1');
    expect(mockCache.set.mock.calls[0][0]).toBe('analytics:o1');
  });
  test('a broken cache never breaks analytics', async () => {
    mockCache.get.mockRejectedValue(new Error('redis down')); mockCache.set.mockRejectedValue(new Error('redis down'));
    expect((await service.dashboard('o1', NOW)).totalIssues).toBe(4);
  });
});

describe('project analytics', () => {
  test('is scoped to org AND project, and returns the project', async () => {
    const r = await service.project('o1', 'pA', NOW);
    expect(r.project).toEqual({ id: 'pA', key: 'DEV', name: 'Dev', status: 'ACTIVE' });
    expect(mockRepo.findProject).toHaveBeenCalledWith('o1', 'pA');
    expect(mockRepo.byStatus).toHaveBeenCalledWith({ organizationId: 'o1', projectId: 'pA' });
    expect(mockRepo.openPRs).toHaveBeenCalledWith({ organizationId: 'o1', projectId: 'pA' });
    expect(r.totalIssues).toBe(4);
  });
  test('a project outside the organization returns null and runs no issue queries', async () => {
    wire({ findProject: jest.fn().mockResolvedValue(null) });
    expect(await service.project('o2', 'pA', NOW)).toBeNull();
    expect(mockRepo.byStatus).toHaveBeenCalledTimes(0);
  });
  test('is never cached (always reflects the database)', async () => {
    await service.project('o1', 'pA', NOW);
    expect(mockCache.get).toHaveBeenCalledTimes(0);
    expect(mockCache.set).toHaveBeenCalledTimes(0);
  });
});
