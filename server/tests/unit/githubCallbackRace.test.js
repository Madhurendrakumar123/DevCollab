// Regression: two organizations finishing the GitHub App install callback for the SAME installation at the same time.
// The loser's upsert only updates the existing row (organizationId is never changed), so without the guard it was told
// "connected" and then synced the other organization's repositories into its own tenant.
jest.mock('../../src/config/env', () => ({ NODE_ENV: 'test', CLIENT_URL: 'http://app.test' }));
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../../src/modules/github/github.state', () => ({
  signState: () => 's', consumeState: async () => true,
  verifyState: (t) => { if (typeof t !== 'string' || !t.startsWith('state:')) throw new Error('bad'); const [, orgId, userId] = t.split(':'); return { orgId, userId, jti: 'j' }; },
}));
const mockRepo = {
  membership: async () => ({ role: 'ADMIN' }), findInstallationByGithubId: async () => null, upsertInstallation: async () => ({}),
};
jest.mock('../../src/modules/github/github.repository', () => mockRepo);
const mockSync = { calls: [], syncInstallation: async (...a) => { mockSync.calls.push(a); return { synced: 1, removed: 0, complete: true }; } };
jest.mock('../../src/modules/github/githubSync.service', () => mockSync);
jest.mock('../../src/infrastructure/github/githubClient', () => ({
  getInstallation: async () => ({ account: { login: 'acme', type: 'Organization' } }), isConfigured: () => true, isOAuthConfigured: () => false,
}));
jest.mock('../../src/modules/pullRequests/pullRequest.service', () => ({}));
const mockActivity = { records: [], record: async (r) => { mockActivity.records.push(r); } };
jest.mock('../../src/modules/activity/activity.service', () => mockActivity);

const service = require('../../src/modules/github/github.service');
const result = (url) => new URL(url).searchParams.get('github');
const cb = (orgId) => service.handleCallback({ installation_id: '42', setup_action: 'install', code: 'c', state: `state:${orgId}:u1` });
beforeEach(() => { mockSync.calls = []; mockActivity.records = []; mockRepo.findInstallationByGithubId = async () => null; });

test('normal connect still works', async () => {
  mockRepo.upsertInstallation = async ({ organizationId }) => ({ organizationId });
  expect(result(await cb('orgB'))).toBe('connected');
  expect(mockSync.calls).toEqual([['orgB', 42n]]);
});
test('RACE: the installation row already belongs to another organization -> already_connected, nothing is synced or logged', async () => {
  mockRepo.upsertInstallation = async () => ({ organizationId: 'orgA' }); // the upsert hit the row created by orgA a moment ago
  expect(result(await cb('orgB'))).toBe('already_connected');
  expect(mockSync.calls).toEqual([]);
  expect(mockActivity.records).toEqual([]);
});
test('the pre-existing check for an installation owned by another organization is unchanged', async () => {
  mockRepo.findInstallationByGithubId = async () => ({ organizationId: 'orgA' });
  mockRepo.upsertInstallation = async () => { throw new Error('must not be reached'); };
  expect(result(await cb('orgB'))).toBe('already_connected');
});
