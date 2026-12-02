jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
// Part 6's notify() is stubbed at the boundary (the in-memory DB has no membership / preference tables). The stub keeps the
// real contract the PR handler relies on: it writes through the PASSED transaction client, is idempotent per (userId, dedupeKey),
// and resolves to the stored row, or null for a duplicate.
jest.mock('../../src/modules/notifications/notification.service', () => ({
  notify: async (userId, type, payload, { tx, organizationId, dedupeKey }) => {
    const { count } = await tx.notification.createMany({ data: [{ userId, type, payload, organizationId, dedupeKey }], skipDuplicates: true });
    return count ? tx.notification.findFirst({ where: { userId, dedupeKey } }) : null;
  },
  dispatch: async () => {},
}));
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({ GITHUB_WEBHOOK_SECRET: 's3cret', NODE_ENV: 'test' }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));
const { db, seedTenant, prPayload, persist, issue, activities, outbox, uid } = require('../support/fixtures');
const mocks = require('../support/mocks');
const { processDelivery } = require('../../src/modules/github/webhook.processor');

let tenant;
beforeEach(() => { db.$reset(); mocks.reset(); tenant = seedTenant(); });
// Persist + process one pull_request delivery, like the queue worker would.
const run = async (action, opts, id) => { const d = await persist('pull_request', prPayload(tenant, action, opts), id); return { id: d, ...(await processDelivery(d)) }; };
const prs = () => db.$table('pullRequest');
const notifs = () => db.$table('notification');

describe('matching PRs to issues', () => {
  test('branch name: opened PR is linked, issue Todo -> In Review, activity + outbox written', async () => {
    const r = await run('opened', { branch: 'feat/dev-1-login', title: 'Add login' });
    expect(r.status).toBe('PROCESSED');
    expect(prs()[0]).toMatchObject({ number: 7, state: 'OPEN', issueId: 'org1-DEV-1', branchName: 'feat/dev-1-login' });
    expect(issue('org1-DEV-1')).toMatchObject({ status: 'IN_REVIEW', branchName: 'feat/dev-1-login' });
    expect(activities('PR_LINKED')).toHaveLength(1);
    expect(activities('STATUS_CHANGED')[0].metadata).toMatchObject({ from: 'TODO', to: 'IN_REVIEW', via: 'github', prNumber: 7 });
    const types = outbox().map((e) => e.type + ':' + (e.payload.event || e.payload.key));
    expect(types).toContain('realtime.org:issue:updated');
    expect(types).toContain('realtime.org:pullRequest:updated');
    expect(types).toContain('cache.invalidate:analytics:org1');
  });

  test('title and closing keyword in the body also match; branch wins over title', async () => {
    await run('opened', { number: 1, branch: 'main', title: 'DEV-2: fix thing' });
    await run('opened', { number: 2, branch: 'main', title: 'Docs', body: 'relates to DEV-3. Closes DEV-4' });
    await run('opened', { number: 3, branch: 'dev-1-a', title: 'DEV-2' });
    expect(prs().map((p) => p.issueId)).toEqual(['org1-DEV-2', 'org1-DEV-4', 'org1-DEV-1']);
  });

  test('look-alike keys without a project, and non-existent issue numbers, link nothing', async () => {
    await run('opened', { number: 1, branch: 'upgrade-utf-8' });
    await run('opened', { number: 2, branch: 'dev-999-nope' });
    await run('opened', { number: 3, branch: 'dev-99999999999999-huge' }); // would overflow Int
    expect(prs().map((p) => p.issueId)).toEqual([null, null, null]);
    expect(activities()).toHaveLength(0);
  });

  test('tenant isolation: an identical key in ANOTHER organization is never touched', async () => {
    db.$reset(); seedTenant({ org: 'org2', installation: 5002, repoGithubId: 7002, fullName: 'evil/repo' }); // attacker org is seeded FIRST so an unscoped query would hit it
    tenant = seedTenant();
    await run('opened', { branch: 'dev-1-x' });
    expect(issue('org1-DEV-1').status).toBe('IN_REVIEW');
    expect(issue('org2-DEV-1').status).toBe('TODO');
    expect(prs()).toHaveLength(1);
    expect(prs()[0].repositoryId).toBe(tenant.repo.id);
    expect(activities().every((a) => a.organizationId === 'org1')).toBe(true);
    expect(outbox('realtime.org').every((e) => e.payload.orgId === 'org1')).toBe(true);
  });

  test('two organizations using the same project key each link inside their own organization (either seed order)', async () => {
    for (const order of [['org1', 'org2'], ['org2', 'org1']]) {
      db.$reset(); mocks.reset();
      const t = {};
      for (const org of order) t[org] = seedTenant({ org, installation: org === 'org1' ? 5001 : 5002, repoGithubId: org === 'org1' ? 7001 : 7002, fullName: `${org}/repo` });
      for (const org of ['org1', 'org2']) {
        const d = await persist('pull_request', prPayload(t[org], 'opened', { number: 3, branch: 'dev-2-x' })); await processDelivery(d);
        expect(issue(`${org}-DEV-2`).status).toBe('IN_REVIEW');
      }
      expect(issue('org1-DEV-1').status).toBe('TODO');
      expect(activities('PR_LINKED').map((a) => a.organizationId).sort()).toEqual(['org1', 'org2']);
    }
  });

  test('a repository unknown to DevCollab under a known installation is created in THAT installation\'s org only', async () => {
    const p = prPayload(tenant, 'opened'); p.repository = { id: 8888, full_name: 'acme/new-repo', private: true };
    const d = await persist('pull_request', p); await processDelivery(d);
    const repo = db.$table('repository').find((r) => r.fullName === 'acme/new-repo');
    expect(repo).toMatchObject({ organizationId: 'org1', isPrivate: true });
  });

  test('editing the title to add a key links the PR once and moves the issue to In Review', async () => {
    await run('opened', { branch: 'main', title: 'No key', at: 10 });
    expect(prs()[0].issueId).toBeNull();
    await run('edited', { branch: 'main', title: 'DEV-3: now with key', at: 20 });
    await run('edited', { branch: 'main', title: 'DEV-3: now with key (typo)', at: 30 });
    expect(prs()[0].issueId).toBe('org1-DEV-3');
    expect(activities('PR_LINKED')).toHaveLength(1);
    expect(issue('org1-DEV-3').status).toBe('IN_REVIEW');
  });

  test('once linked a PR stays on the same issue even if the title later mentions another', async () => {
    await run('opened', { branch: 'dev-1-a', at: 10 });
    await run('edited', { branch: 'dev-1-a', title: 'DEV-2 instead', at: 20 });
    expect(prs()[0].issueId).toBe('org1-DEV-1');
  });
});

describe('lifecycle transitions', () => {
  test('draft PR only reaches In Progress; ready_for_review moves it on', async () => {
    await run('opened', { draft: true, at: 10 });
    expect(issue('org1-DEV-1').status).toBe('IN_PROGRESS');
    await run('ready_for_review', { draft: false, at: 20 });
    expect(issue('org1-DEV-1').status).toBe('IN_REVIEW');
  });

  test('merged: issue Done with completedAt, assignee and reporter notified exactly once', async () => {
    await run('opened', { at: 10 });
    await run('closed', { state: 'closed', merged: true, at: 20 });
    expect(issue('org1-DEV-1')).toMatchObject({ status: 'DONE' });
    expect(issue('org1-DEV-1').completedAt).toBeTruthy();
    expect(prs()[0]).toMatchObject({ state: 'MERGED' });
    expect(prs()[0].mergedAt).toBeTruthy();
    expect(activities('COMPLETED')).toHaveLength(1);
    expect(notifs().map((n) => n.userId).sort()).toEqual(['assignee1', 'reporter1']);
    expect(notifs().every((n) => n.type === 'PR_MERGED' && n.payload.prNumber === 7 && n.organizationId === 'org1')).toBe(true);
    // email / realtime side effects are deferred to the outbox (after commit), one dispatch event per stored notification
    const dispatches = outbox().filter((e) => e.type === 'notification.dispatch');
    expect(dispatches.map((e) => e.payload.notificationId).sort()).toEqual(notifs().map((n) => n.id).sort());
  });

  test('closed without merge: back to In Progress only if no other PR is still open', async () => {
    await run('opened', { number: 7, at: 10 });
    await run('opened', { number: 8, branch: 'dev-1-second', at: 11 });
    await run('closed', { number: 7, state: 'closed', at: 20 });
    expect(issue('org1-DEV-1').status).toBe('IN_REVIEW');
    await run('closed', { number: 8, branch: 'dev-1-second', state: 'closed', at: 21 });
    expect(issue('org1-DEV-1').status).toBe('IN_PROGRESS');
  });

  test('a manual move is never undone: Done stays Done on reopen; synchronize does nothing', async () => {
    await run('opened', { at: 10 });
    issue('org1-DEV-1').status = 'DONE';
    await run('reopened', { at: 20 });
    await run('synchronize', { at: 30 });
    expect(issue('org1-DEV-1').status).toBe('DONE');
  });

  test('compare-and-set: a concurrent manual change between read and write is re-evaluated, not overwritten', async () => {
    let fired = false;
    db.$state.hooks.push((table, op) => { if (!fired && table === 'issue' && op === 'updateMany') { fired = true; issue('org1-DEV-1').status = 'DONE'; } });
    await run('opened', { at: 10 });
    expect(issue('org1-DEV-1').status).toBe('DONE');       // the user's move won
    expect(activities('STATUS_CHANGED')).toHaveLength(0);   // and we did not log a transition that did not happen
  });
});

describe('duplicates', () => {
  test('replaying the SAME logical event under a NEW delivery id creates no duplicate activity or notifications', async () => {
    await run('opened', { at: 10 });
    await run('closed', { state: 'closed', merged: true, at: 20 });
    const snapshot = { a: activities().length, n: notifs().length, p: prs().length };
    await run('closed', { state: 'closed', merged: true, at: 20 });   // GitHub re-sends with a different delivery id
    await run('opened', { at: 10 });
    expect({ a: activities().length, n: notifs().length, p: prs().length }).toEqual(snapshot);
    expect(issue('org1-DEV-1').status).toBe('DONE');
  });

  test('the same delivery id twice produces effects once', async () => {
    const id = uid();
    await run('opened', {}, id);
    const before = { a: activities().length, o: outbox().length };
    expect((await processDelivery(id)).status).toBe('SKIPPED');
    expect({ a: activities().length, o: outbox().length }).toEqual(before);
  });
});

describe('out-of-order delivery', () => {
  test('merge arrives before open: the late "opened" cannot resurrect the PR or reopen the issue', async () => {
    await run('closed', { state: 'closed', merged: true, at: 20 });
    const r = await run('opened', { at: 10 });
    expect(r.result).toMatchObject({ ignored: 'stale event' });
    expect(prs()[0].state).toBe('MERGED');
    expect(issue('org1-DEV-1').status).toBe('DONE');
  });

  test('closed arrives AFTER a later reopen: the timestamp rule keeps the PR open (state-only rule could not)', async () => {
    await run('opened', { at: 10 });
    await run('reopened', { at: 30 });
    const r = await run('closed', { state: 'closed', at: 20 });
    expect(r.result).toMatchObject({ ignored: 'stale event', reason: 'older than stored state' });
    expect(prs()[0].state).toBe('OPEN');
  });

  test('a merged PR never goes back, even if a later-stamped CLOSED payload shows up', async () => {
    await run('closed', { state: 'closed', merged: true, at: 20 });
    const r = await run('closed', { state: 'closed', merged: false, at: 99 });
    expect(r.result.ignored).toBe('stale event');
    expect(prs()[0].state).toBe('MERGED');
  });

  test('payloads without updated_at (e.g. the demo script) fall back to the state-only rule', async () => {
    const mk = (action, extra = {}) => { const p = prPayload(tenant, action, extra); delete p.pull_request.updated_at; return p; };
    await processDelivery(await persist('pull_request', mk('closed', { state: 'closed', merged: true })));
    const d = await persist('pull_request', mk('opened')); const r = await processDelivery(d);
    expect(r.result.ignored).toBe('stale event');
  });

  test('github timestamp never moves backwards', async () => {
    await run('opened', { at: 50 });
    await run('edited', { at: 40, title: 'late edit' });
    expect(prs()[0].githubUpdatedAt.toISOString()).toBe(require('../support/fixtures').t(50));
  });
});

describe('malformed input', () => {
  test('missing pull_request / number is IGNORED (permanent), not retried', async () => {
    const d = await persist('pull_request', { action: 'opened', installation: { id: tenant.installation }, repository: { id: tenant.repoGithubId, full_name: tenant.fullName } });
    expect((await processDelivery(d)).status).toBe('IGNORED');
  });
});
