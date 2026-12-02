process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://app.test';
const seenStates = new Set();
const mockRedisSet = jest.fn(async (k) => (seenStates.has(k) ? null : (seenStates.add(k), 'OK')));
jest.mock('../../src/config/redis', () => ({ getRedis: () => ({ set: mockRedisSet }) }));
const mockRepo = {
  membership: jest.fn(), findInstallationByGithubId: jest.fn(), upsertInstallation: jest.fn(async () => {}), listInstallations: jest.fn(),
  findInstallationInOrg: jest.fn(), findRepo: jest.fn(), findProject: jest.fn(), updateRepo: jest.fn(async (id, d) => ({ id, ...d })),
};
jest.mock('../../src/modules/github/github.repository', () => mockRepo);
const mockSync = { syncInstallation: jest.fn(), removeInstallation: jest.fn(async () => {}) };
jest.mock('../../src/modules/github/githubSync.service', () => mockSync);
const mockGh = { getInstallation: jest.fn(), deleteInstallation: jest.fn(), isConfigured: jest.fn(() => true), isOAuthConfigured: jest.fn(() => true) };
jest.mock('../../src/infrastructure/github/githubClient', () => mockGh);
jest.mock('../../src/modules/pullRequests/pullRequest.service', () => ({}));
const mockActivity = { record: jest.fn(async () => {}) };
jest.mock('../../src/modules/activity/activity.service', () => mockActivity);

const app = require('../../src/modules/github/githubApp.service');
const state = require('../../src/modules/github/github.state');
const service = require('../../src/modules/github/github.service');

const okInfo = { account: { login: 'acme', type: 'Organization' } };
let ownership;
beforeEach(() => {
  jest.clearAllMocks(); seenStates.clear();
  mockRepo.membership.mockResolvedValue({ role: 'ADMIN' });
  mockRepo.findInstallationByGithubId.mockResolvedValue(null);
  mockGh.getInstallation.mockResolvedValue(okInfo);
  mockSync.syncInstallation.mockResolvedValue({ synced: 2, removed: 0, complete: true });
  ownership = jest.spyOn(app, 'assertUserOwnsInstallation').mockResolvedValue();
});
const st = (o = {}) => app.signState({ orgId: 'org1', userId: 'u1', ...o });
const cb = (extra = {}, s = st()) => service.handleCallback({ installation_id: '42', setup_action: 'install', code: 'c', state: s, ...extra });
const result = (url) => new URL(url).searchParams.get('github');

describe('callback', () => {
  test('happy path connects, records activity, syncs and lands on the org GitHub page', async () => {
    const url = await cb();
    expect(url).toBe('http://app.test/o/org1/github?github=connected');
    expect(mockRepo.upsertInstallation).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org1', installationId: 42n, accountLogin: 'acme', installedById: 'u1' }));
    expect(ownership).toHaveBeenCalledWith('c', '42');
    expect(mockSync.syncInstallation).toHaveBeenCalledWith('org1', 42n);
    expect(mockActivity.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'GITHUB_CONNECTED' }));
  });
  test('missing, garbage, oversized or array state is rejected before anything else happens', async () => {
    for (const bad of [undefined, 'junk', 'x'.repeat(5000), ['a', 'b']]) {
      expect(result(await service.handleCallback({ installation_id: '42', state: bad }))).toBe('invalid_state');
    }
    expect(mockRepo.membership).not.toHaveBeenCalled();
  });
  test('a replayed state is rejected the second time', async () => {
    const s = st();
    expect(result(await cb({}, s))).toBe('connected');
    expect(result(await cb({}, s))).toBe('invalid_state');
    expect(mockRepo.upsertInstallation).toHaveBeenCalledTimes(1);
  });
  test('state store (Redis) unavailable -> callback is rejected and nothing is stored', async () => {
    mockRedisSet.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(result(await cb())).toBe('error');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
    expect(mockRepo.membership).not.toHaveBeenCalled();
  });
  test('a user demoted or removed since starting the flow cannot connect', async () => {
    mockRepo.membership.mockResolvedValue({ role: 'MEMBER' });
    expect(result(await cb())).toBe('forbidden');
    mockRepo.membership.mockResolvedValue(null);
    expect(result(await cb({}, st()))).toBe('forbidden');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
  test('installation the user does not own is refused (unverified) and nothing is stored', async () => {
    ownership.mockRejectedValue(Object.assign(new Error('no'), { status: 403 }));
    expect(result(await cb())).toBe('unverified');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
  test('an installation already attached to another organization is refused', async () => {
    mockRepo.findInstallationByGithubId.mockResolvedValue({ organizationId: 'org2' });
    expect(result(await cb())).toBe('already_connected');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
  test('re-connecting the same installation to the same org is allowed (idempotent)', async () => {
    mockRepo.findInstallationByGithubId.mockResolvedValue({ organizationId: 'org1' });
    expect(result(await cb())).toBe('connected');
  });
  test('request-only installs are pending; malformed or oversized ids are invalid', async () => {
    expect(result(await cb({ setup_action: 'request' }))).toBe('pending');
    expect(result(await cb({ installation_id: undefined }, st()))).toBe('pending');
    for (const id of ['abc', '1; DROP', '9'.repeat(25), ['1', '2']]) expect(result(await cb({ installation_id: id }, st()))).toBe('invalid');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
  test('a suspended installation is not connected', async () => {
    mockGh.getInstallation.mockResolvedValue({ ...okInfo, suspended_at: '2026-01-01T00:00:00Z' });
    expect(result(await cb())).toBe('suspended');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
  test('GitHub failing during the initial import still leaves the installation connected', async () => {
    mockSync.syncInstallation.mockRejectedValue(Object.assign(new Error('down'), { code: 'GITHUB_ERROR' }));
    expect(result(await cb())).toBe('connected');
    expect(mockRepo.upsertInstallation).toHaveBeenCalled();
  });
  test('GitHub failing while verifying/looking up the installation is a generic error and stores nothing', async () => {
    mockGh.getInstallation.mockRejectedValue(Object.assign(new Error('down'), { status: 502 }));
    expect(result(await cb())).toBe('error');
    expect(mockRepo.upsertInstallation).not.toHaveBeenCalled();
  });
});

describe('syncAll', () => {
  const inst = (n) => ({ id: `i${n}`, installationId: BigInt(n), accountLogin: `a${n}` });
  test('requires a connected installation', async () => {
    mockRepo.listInstallations.mockResolvedValue([]);
    await expect(service.syncAll('org1')).rejects.toMatchObject({ status: 400 });
  });
  test('one suspended / uninstalled / failing installation does not block the rest', async () => {
    mockRepo.listInstallations.mockResolvedValue([inst(1), inst(2), inst(3), inst(4)]);
    mockSync.syncInstallation
      .mockResolvedValueOnce({ synced: 5, removed: 1, complete: true })
      .mockRejectedValueOnce(Object.assign(new Error('s'), { code: 'GITHUB_INSTALLATION_SUSPENDED' }))
      .mockRejectedValueOnce(Object.assign(new Error('g'), { code: 'GITHUB_NOT_FOUND' }))
      .mockRejectedValueOnce(Object.assign(new Error('e'), { code: 'GITHUB_ERROR' }));
    mockGh.getInstallation.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'GITHUB_NOT_FOUND' }));
    const r = await service.syncAll('org1');
    expect(r.synced).toBe(5); expect(r.removed).toBe(1);
    expect(r.installations.map((i) => i.status)).toEqual(['ok', 'suspended', 'removed', 'error']);
    expect(mockSync.removeInstallation).toHaveBeenCalledTimes(1);
  });
  test('a 404 that GitHub does not confirm is NOT treated as uninstalled', async () => {
    mockRepo.listInstallations.mockResolvedValue([inst(1), inst(2)]);
    mockSync.syncInstallation.mockResolvedValueOnce({ synced: 1, removed: 0, complete: true }).mockRejectedValueOnce(Object.assign(new Error('g'), { code: 'GITHUB_NOT_FOUND' }));
    mockGh.getInstallation.mockResolvedValue(okInfo);
    const r = await service.syncAll('org1');
    expect(r.installations[1].status).toBe('error');
    expect(mockSync.removeInstallation).not.toHaveBeenCalled();
  });
  test('if every installation fails the real error is surfaced', async () => {
    mockRepo.listInstallations.mockResolvedValue([inst(1)]);
    mockSync.syncInstallation.mockRejectedValue(Object.assign(new Error('rl'), { code: 'GITHUB_RATE_LIMITED', status: 503 }));
    await expect(service.syncAll('org1')).rejects.toMatchObject({ code: 'GITHUB_RATE_LIMITED' });
  });
});

describe('repository <-> project association', () => {
  test('unknown repository (or one from another org) is 404', async () => {
    mockRepo.findRepo.mockResolvedValue(null);
    await expect(service.updateRepository('org1', 'r1', { projectId: 'p1' }, 'u1')).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.findRepo).toHaveBeenCalledWith('org1', 'r1');
  });
  test('a project from another organization is refused', async () => {
    mockRepo.findRepo.mockResolvedValue({ id: 'r1', fullName: 'o/r', projectId: null });
    mockRepo.findProject.mockResolvedValue(null);
    await expect(service.updateRepository('org1', 'r1', { projectId: 'pX' }, 'u1')).rejects.toMatchObject({ status: 400 });
    expect(mockRepo.findProject).toHaveBeenCalledWith('org1', 'pX');
    expect(mockRepo.updateRepo).not.toHaveBeenCalled();
  });
  test('linking, unlinking and no-op changes', async () => {
    mockRepo.findRepo.mockResolvedValue({ id: 'r1', fullName: 'o/r', projectId: null });
    mockRepo.findProject.mockResolvedValue({ id: 'p1' });
    await service.updateRepository('org1', 'r1', { projectId: 'p1' }, 'u1');
    expect(mockActivity.record).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'GITHUB_REPOSITORY_LINKED', organizationId: 'org1', actorId: 'u1' }));
    mockRepo.findRepo.mockResolvedValue({ id: 'r1', fullName: 'o/r', projectId: 'p1' });
    await service.updateRepository('org1', 'r1', { projectId: null }, 'u1');
    expect(mockActivity.record).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'GITHUB_REPOSITORY_UNLINKED' }));
    mockActivity.record.mockClear();
    await service.updateRepository('org1', 'r1', { projectId: 'p1' }, 'u1');
    expect(mockActivity.record).not.toHaveBeenCalled();
  });
});

describe('disconnect', () => {
  test('is scoped to the caller org and removes locally even if GitHub refuses the uninstall', async () => {
    mockRepo.findInstallationInOrg.mockResolvedValue(null);
    await expect(service.disconnect('org1', 'i9', 'u1')).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.findInstallationInOrg).toHaveBeenCalledWith('org1', 'i9');
    mockRepo.findInstallationInOrg.mockResolvedValue({ id: 'i1', organizationId: 'org1', installationId: 5n, accountLogin: 'acme' });
    mockGh.deleteInstallation.mockRejectedValue(new Error('403'));
    await service.disconnect('org1', 'i1', 'u1');
    expect(mockSync.removeInstallation).toHaveBeenCalled();
    expect(mockActivity.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'GITHUB_DISCONNECTED' }));
  });
});
