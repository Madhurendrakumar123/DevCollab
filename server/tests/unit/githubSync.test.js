process.env.NODE_ENV = 'test';
const mockPrisma = {
  repository: { upsert: jest.fn((a) => ({ op: 'upsert', a })), deleteMany: jest.fn(async () => ({ count: 2 })) },
  githubInstallation: { findUnique: jest.fn() },
  $transaction: jest.fn(async (ops) => ops),
};
jest.mock('../../src/infrastructure/database/prisma', () => mockPrisma);
const mockGh = { listInstallationRepos: jest.fn(), evictInstallationToken: jest.fn() };
jest.mock('../../src/infrastructure/github/githubClient', () => mockGh);
const mockRepo = { deleteInstallationAndRepos: jest.fn(async () => {}) };
jest.mock('../../src/modules/github/github.repository', () => mockRepo);
const sync = require('../../src/modules/github/githubSync.service');

const gh = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, full_name: `o/r${i + 1}`, private: i % 2 === 0 }));
beforeEach(() => jest.clearAllMocks());

test('sync upserts tenant-scoped, never overwrites projectId, and removes stale repos of THIS installation only', async () => {
  mockGh.listInstallationRepos.mockResolvedValue({ repositories: gh(3), complete: true });
  const r = await sync.syncInstallation('org1', 777n);
  expect(r).toEqual({ synced: 3, removed: 2, complete: true });
  const upserts = mockPrisma.repository.upsert.mock.calls.map((c) => c[0]);
  expect(upserts).toHaveLength(3);
  for (const u of upserts) {
    expect(u.where.organizationId_githubId.organizationId).toBe('org1');
    expect(u.update).not.toHaveProperty('projectId');
    expect(u.update.installationId).toBe(777n);
  }
  expect(mockPrisma.repository.deleteMany).toHaveBeenCalledWith({
    where: { organizationId: 'org1', installationId: 777n, githubId: { notIn: [1n, 2n, 3n] } },
  });
});

test('an incomplete listing never deletes anything', async () => {
  mockGh.listInstallationRepos.mockResolvedValue({ repositories: gh(3), complete: false });
  const r = await sync.syncInstallation('org1', 778n);
  expect(r).toEqual({ synced: 3, removed: 0, complete: false });
  expect(mockPrisma.repository.deleteMany).not.toHaveBeenCalled();
});

test('a GitHub failure leaves existing data untouched', async () => {
  mockGh.listInstallationRepos.mockRejectedValue(Object.assign(new Error('x'), { code: 'GITHUB_ERROR' }));
  await expect(sync.syncInstallation('org1', 779n)).rejects.toMatchObject({ code: 'GITHUB_ERROR' });
  expect(mockPrisma.repository.upsert).not.toHaveBeenCalled();
  expect(mockPrisma.repository.deleteMany).not.toHaveBeenCalled();
});

test('large listings are written in chunked transactions', async () => {
  mockGh.listInstallationRepos.mockResolvedValue({ repositories: gh(250), complete: true });
  await sync.syncInstallation('org1', 780n);
  expect(mockPrisma.$transaction).toHaveBeenCalledTimes(3);
});

test('concurrent syncs of the same installation share one run; different installations do not', async () => {
  const releases = [];
  mockGh.listInstallationRepos.mockImplementation(() => new Promise((res) => { releases.push(() => res({ repositories: gh(1), complete: true })); }));
  const a = sync.syncInstallation('org1', 781n);
  const b = sync.syncInstallation('org1', 781n);
  expect(a).toBe(b);
  const c = sync.syncInstallation('org1', 782n);
  expect(c).not.toBe(a);
  releases.forEach((r) => r());
  await Promise.all([a, c]);
  expect(mockGh.listInstallationRepos).toHaveBeenCalledTimes(2);
});

test('installation deleted webhook removes installation + repos and evicts the token; unknown installation is ignored', async () => {
  mockPrisma.githubInstallation.findUnique.mockResolvedValue({ id: 'i1', organizationId: 'org1', installationId: 5n });
  expect(await sync.handleInstallationEvent({ action: 'deleted', installation: { id: 5 } })).toEqual({ removed: true });
  expect(mockRepo.deleteInstallationAndRepos).toHaveBeenCalledWith('org1', expect.objectContaining({ id: 'i1' }));
  expect(mockGh.evictInstallationToken).toHaveBeenCalledWith(5n);
  mockPrisma.githubInstallation.findUnique.mockResolvedValue(null);
  expect(await sync.handleInstallationEvent({ action: 'deleted', installation: { id: 6 } })).toEqual({ ignored: 'unknown installation' });
});

test('suspend keeps data and drops the token; unsuspend re-syncs', async () => {
  mockPrisma.githubInstallation.findUnique.mockResolvedValue({ id: 'i1', organizationId: 'org1', installationId: 9n });
  expect(await sync.handleInstallationEvent({ action: 'suspend', installation: { id: 9 } })).toEqual({ suspended: true });
  expect(mockRepo.deleteInstallationAndRepos).not.toHaveBeenCalled();
  expect(mockPrisma.repository.deleteMany).not.toHaveBeenCalled();
  mockGh.listInstallationRepos.mockResolvedValue({ repositories: gh(1), complete: true });
  expect(await sync.handleInstallationEvent({ action: 'unsuspend', installation: { id: 9 } })).toMatchObject({ unsuspended: true, synced: 1 });
});

test('installation_repositories removal is scoped to the installation and its organization', async () => {
  mockPrisma.githubInstallation.findUnique.mockResolvedValue({ id: 'i1', organizationId: 'org1', installationId: 5n });
  const r = await sync.handleInstallationRepositories({ installation: { id: 5 }, repositories_added: gh(2), repositories_removed: [{ id: 40 }] });
  expect(r).toEqual({ added: 2, removed: 1 });
  expect(mockPrisma.repository.deleteMany).toHaveBeenCalledWith({ where: { organizationId: 'org1', installationId: 5n, githubId: { in: [40n] } } });
});
