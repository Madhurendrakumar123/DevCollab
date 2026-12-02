jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({ GITHUB_WEBHOOK_SECRET: 's3cret', NODE_ENV: 'test' }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));
const { db, seedTenant, pushPayload, persist, issue, activities, outbox, sha } = require('../support/fixtures');
const mocks = require('../support/mocks');
const { processDelivery } = require('../../src/modules/github/webhook.processor');

let tenant;
beforeEach(() => { db.$reset(); mocks.reset(); tenant = seedTenant(); });
const run = async (opts, payloadMut) => { const p = pushPayload(tenant, opts); if (payloadMut) payloadMut(p); const d = await persist('push', p); return { id: d, ...(await processDelivery(d)) }; };
const commits = () => db.$table('commit');

describe('branch creation', () => {
  test('new branch named after an issue: Todo -> In Progress, branch saved, BRANCH_CREATED once', async () => {
    const r = await run({ branch: 'feat/dev-4-webhooks', created: true });
    expect(r.status).toBe('PROCESSED');
    expect(issue('org1-DEV-4')).toMatchObject({ status: 'IN_PROGRESS', branchName: 'feat/dev-4-webhooks' });
    expect(activities('BRANCH_CREATED')).toHaveLength(1);
    await run({ branch: 'feat/dev-4-webhooks', created: true });           // replay under another delivery id
    expect(activities('BRANCH_CREATED')).toHaveLength(1);
    expect(activities('STATUS_CHANGED')).toHaveLength(1);
  });

  test('demo-script style payload (no commits array) still works', async () => {
    const r = await run({ branch: 'feat/dev-4-x', created: true }, (p) => { delete p.commits; });
    expect(r.status).toBe('PROCESSED');
    expect(issue('org1-DEV-4').status).toBe('IN_PROGRESS');
  });

  test('tag pushes, deleted branches and empty non-creating pushes are ignored', async () => {
    expect((await run({ ref: 'refs/tags/v1' })).result.ignored).toBeTruthy();
    expect((await run({ branch: 'dev-1-x', deleted: true })).result.ignored).toBeTruthy();
    expect((await run({ branch: 'dev-1-x' })).result.ignored).toBeTruthy();
    expect(commits()).toHaveLength(0);
  });
});

describe('commits', () => {
  test('commits are stored once, linked by message key (branch as fallback), with ONE activity per issue', async () => {
    const r = await run({ branch: 'dev-1-feature', commits: [{ i: 1, message: 'DEV-2: fix parser\n\nbody' }, { i: 2, message: 'wip' }, { i: 3, message: 'unrelated utf-8 note' }] });
    expect(r.result.newCommits).toBe(3);
    const byIssue = Object.fromEntries(commits().map((c) => [c.sha, c.issueId]));
    expect(byIssue[sha(1)]).toBe('org1-DEV-2');
    expect(byIssue[sha(2)]).toBe('org1-DEV-1');   // fallback to branch issue
    expect(byIssue[sha(3)]).toBe('org1-DEV-1');   // "utf-8" is not a project key
    expect(commits()[0]).toMatchObject({ repositoryId: tenant.repo.id, branchName: 'dev-1-feature', authorLogin: 'octo' });
    const pushed = activities('COMMITS_PUSHED');
    expect(pushed).toHaveLength(2);
    expect(pushed.find((a) => a.entityId === 'org1-DEV-2').metadata).toMatchObject({ count: 1, headMessage: 'DEV-2: fix parser' });
    expect(issue('org1-DEV-2').status).toBe('IN_PROGRESS');
  });

  test('redelivery / overlapping pushes never duplicate commits or activity', async () => {
    await run({ branch: 'dev-1-feature', commits: [{ i: 1 }, { i: 2 }] });
    const a = activities().length; const o = outbox().length;
    const r = await run({ branch: 'dev-1-feature', commits: [{ i: 1 }, { i: 2 }] });
    expect(r.result.newCommits).toBe(0);
    expect(commits()).toHaveLength(2);
    expect(activities()).toHaveLength(a);
    const r2 = await run({ branch: 'dev-1-feature', commits: [{ i: 2 }, { i: 3 }] });
    expect(r2.result.newCommits).toBe(1);
    expect(commits()).toHaveLength(3);
    expect(activities('COMMITS_PUSHED').pop().metadata.count).toBe(1);
  });

  test('commits never move an issue that is not in Todo (including Done)', async () => {
    issue('org1-DEV-1').status = 'DONE';
    issue('org1-DEV-2').status = 'IN_REVIEW';
    await run({ branch: 'main', commits: [{ i: 1, message: 'DEV-1 follow-up' }, { i: 2, message: 'DEV-2 tweak' }] });
    expect(issue('org1-DEV-1').status).toBe('DONE');
    expect(issue('org1-DEV-2').status).toBe('IN_REVIEW');
    expect(commits()).toHaveLength(2);
  });

  test('closing keywords in commit messages link but do NOT close issues (documented decision)', async () => {
    await run({ branch: 'main', commits: [{ i: 1, message: 'fixes DEV-3' }] });
    expect(issue('org1-DEV-3').status).toBe('IN_PROGRESS');
  });

  test('tenant isolation: a key that only exists in another org links nothing and touches nothing', async () => {
    db.$reset(); seedTenant({ org: 'org2', installation: 5002, repoGithubId: 7002, fullName: 'evil/repo', key: 'DEV' }); // seeded first
    tenant = seedTenant();
    tenant.issues.forEach((i) => db.$table('issue').splice(db.$table('issue').findIndex((x) => x.id === i.id), 1)); // org1 has no DEV-1 at all
    await run({ branch: 'main', commits: [{ i: 1, message: 'DEV-1 sneaky' }] });
    expect(commits()[0].issueId).toBeNull();
    expect(issue('org2-DEV-1').status).toBe('TODO');
    expect(activities()).toHaveLength(0);
  });

  test('invalid shas are dropped, duplicates inside one payload collapse, oversized numbers are skipped safely', async () => {
    const r = await run({ branch: 'main', commits: [{ i: 1, message: 'DEV-99999999999 x' }, { i: 1 }] }, (p) => { p.commits.push({ id: 'not-a-sha', message: 'x' }); });
    expect(r.status).toBe('PROCESSED');
    expect(commits()).toHaveLength(1);
    expect(commits()[0].issueId).toBeNull();
  });

  test('unknown installation: IGNORED, nothing stored', async () => {
    const p = pushPayload(tenant, { branch: 'dev-1-x', commits: [{ i: 1 }] }); p.installation.id = 1;
    const d = await persist('push', p);
    expect((await processDelivery(d)).status).toBe('IGNORED');
    expect(commits()).toHaveLength(0);
  });

  test('push locks: repository stream first, then touched issues in sorted order', async () => {
    await run({ branch: 'dev-4-x', created: true, commits: [{ i: 1, message: 'DEV-3 a' }, { i: 2, message: 'DEV-1 b' }] });
    expect(db.$state.locks.filter((l) => l.startsWith('push:'))).toHaveLength(1);
    const issueLocks = db.$state.locks.filter((l) => l.startsWith('issue:'));
    expect(issueLocks).toEqual([...issueLocks].sort());
  });
});
