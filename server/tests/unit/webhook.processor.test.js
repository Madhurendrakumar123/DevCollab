jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({ GITHUB_WEBHOOK_SECRET: 's3cret', NODE_ENV: 'test' }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));

const { db, seedTenant, prPayload, persist, issue, activities, outbox, uid } = require('../support/fixtures');
const mocks = require('../support/mocks');
const { processDelivery } = require('../../src/modules/github/webhook.processor');
const store = require('../../src/modules/github/webhook.repository');
const cfg = require('../../src/modules/github/webhook.config');

let tenant;
beforeEach(() => { db.$reset(); mocks.reset(); tenant = seedTenant(); });
const row = (id) => db.$table('webhookDelivery').find((d) => d.deliveryId === id);

describe('claim / lifecycle', () => {
  test('processes a persisted delivery once and records the outcome', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const r = await processDelivery(id);
    expect(r.status).toBe('PROCESSED');
    expect(row(id)).toMatchObject({ status: 'PROCESSED', attempts: 1, lockedBy: null, lockedAt: null, lastError: null });
    expect(row(id).processedAt).toBeTruthy();
  });

  test('a delivery that is already processed is skipped (duplicate processing is a no-op)', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    await processDelivery(id);
    const acts = activities().length; const ob = outbox().length;
    expect((await processDelivery(id)).status).toBe('SKIPPED');
    expect(activities()).toHaveLength(acts); expect(outbox()).toHaveLength(ob);
    expect(row(id).attempts).toBe(1);
  });

  test('concurrent workers: exactly one processes the delivery, effects happen once', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const results = await Promise.all(Array.from({ length: 6 }, () => processDelivery(id)));
    expect(results.filter((r) => r.status !== 'SKIPPED')).toHaveLength(1);
    expect(db.$table('pullRequest')).toHaveLength(1);
    expect(activities('PR_LINKED')).toHaveLength(1);
    expect(row(id).attempts).toBe(1);
  });

  test('unknown event type is recorded as IGNORED, not left pending', async () => {
    const id = await persist('release', { action: 'published' });
    expect((await processDelivery(id)).status).toBe('IGNORED');
    expect(row(id).status).toBe('IGNORED');
  });

  test('payloads that cannot be matched to a tenant are IGNORED (no retry storm)', async () => {
    const p = prPayload(tenant, 'opened'); p.installation.id = 424242;
    const id = await persist('pull_request', p);
    expect((await processDelivery(id)).status).toBe('IGNORED');
    expect(row(id).result).toMatchObject({ ignored: 'unknown installation or repository' });
    expect(db.$table('pullRequest')).toHaveLength(0);
  });
});

describe('failure handling', () => {
  const boom = (registry = {}) => ({ pull_request: { transactional: true, handle: async ({ tx }) => { await tx.pullRequest.create({ data: { repositoryId: 'r', number: 1, title: 't', url: 'u' } }); throw new Error('db exploded'); } }, ...registry });

  test('handler error rolls back all its writes and schedules a retry with backoff', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const now = new Date(Date.now() + 1000);
    const r = await processDelivery(id, { registry: boom(), now: () => now });
    expect(r.status).toBe('RETRY');
    expect(db.$table('pullRequest')).toHaveLength(0);               // partial write rolled back
    const d = row(id);
    expect(d).toMatchObject({ status: 'RETRY', attempts: 1, lockedBy: null });
    expect(d.lastError).toContain('db exploded');
    expect(d.nextAttemptAt.getTime()).toBeGreaterThan(now.getTime());
  });

  test('a retry is not claimable before nextAttemptAt, and is afterwards', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const now = new Date(Date.now() + 1000);
    await processDelivery(id, { registry: boom(), now: () => now });
    expect((await processDelivery(id, { now: () => now })).status).toBe('SKIPPED');
    const later = new Date(now.getTime() + cfg.backoffCapMs + 1000);
    expect((await processDelivery(id, { now: () => later })).status).toBe('PROCESSED');
    expect(row(id).attempts).toBe(2);
  });

  test('after max attempts the delivery is dead-lettered (FAILED) and never claimed again', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    let t = new Date(Date.now() + 1000); let last;
    for (let i = 0; i < cfg.maxAttempts; i += 1) { last = await processDelivery(id, { registry: boom(), now: () => t }); t = new Date(t.getTime() + 3_600_000); }
    expect(last.status).toBe('FAILED');
    expect(row(id).status).toBe('FAILED');
    expect((await processDelivery(id, { now: () => new Date(t.getTime() + 9e9) })).status).toBe('SKIPPED');
  });

  test('a FAILED delivery can be requeued by an operator and then succeeds', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    db.$table('webhookDelivery')[0].status = 'FAILED';
    expect(await store.requeue(id)).toBe(true);
    expect((await processDelivery(id)).status).toBe('PROCESSED');
  });

  test('backoff grows exponentially, is capped and jittered', () => {
    const mid = () => 0.5;
    expect(store.backoffMs(1, mid)).toBe(cfg.backoffBaseMs);
    expect(store.backoffMs(2, mid)).toBe(cfg.backoffBaseMs * 2);
    expect(store.backoffMs(30, mid)).toBe(cfg.backoffCapMs);
    expect(store.backoffMs(1, () => 0)).toBeLessThanOrEqual(cfg.backoffBaseMs);
  });
});

describe('crash recovery and fencing', () => {
  test('a PROCESSING delivery with a fresh lease is left alone; an expired lease is reclaimed', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const d = db.$table('webhookDelivery')[0];
    const now = new Date(Date.now() + 1000);
    Object.assign(d, { status: 'PROCESSING', lockedBy: 'dead-worker', lockedAt: new Date(now.getTime() - 1000), attempts: 1 });
    expect((await processDelivery(id, { now: () => now })).status).toBe('SKIPPED');
    const later = new Date(now.getTime() + cfg.leaseMs + 1);
    expect((await processDelivery(id, { now: () => later })).status).toBe('PROCESSED');
    expect(row(id).attempts).toBe(2);
  });

  test('a zombie that lost its lease cannot commit: its transaction rolls back', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const registry = { pull_request: { transactional: true, handle: async ({ tx, delivery }) => {
      await tx.pullRequest.create({ data: { repositoryId: 'r', number: 1, title: 't', url: 'u' } });
      row(id).lockedBy = 'someone-else';                       // lease stolen while we were working
      return { ok: true };
    } } };
    const r = await processDelivery(id, { registry });
    expect(r.status).toBe('LOST_LEASE');
    expect(db.$table('pullRequest')).toHaveLength(0);
    expect(row(id).lockedBy).toBe('someone-else');             // the new owner's state was not overwritten
  });
});

describe('atomicity', () => {
  test('a failure at COMMIT time leaves neither business rows nor a "processed" mark (they commit together)', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    db.$state.failCommit = true;
    const r = await processDelivery(id);
    db.$state.failCommit = false;
    expect(r.status).toBe('RETRY');
    expect(row(id).status).toBe('RETRY');
    expect(db.$table('pullRequest')).toHaveLength(0);
    expect(outbox()).toHaveLength(0);
    expect((await processDelivery(id, { now: () => new Date(Date.now() + 9e8) })).status).toBe('PROCESSED'); // and the retry then works
    expect(db.$table('pullRequest')).toHaveLength(1);
  });
});

describe('no external side effects inside the transaction', () => {
  test('processing never touches Redis/Socket.IO; realtime work is only queued in the outbox', async () => {
    mocks.state.redis = mocks.makeRedis();
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    await processDelivery(id);
    expect(mocks.state.redis.published).toHaveLength(0);
    expect(outbox('realtime.org').length).toBeGreaterThan(0);
    expect(outbox().every((e) => e.processedAt === null)).toBe(true);
  });

  test('outbox rows roll back with the transaction (no phantom events for failed work)', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    const registry = { pull_request: { transactional: true, handle: async ({ tx }) => { await require('../../src/infrastructure/outbox').enqueue(tx, { type: 'realtime.org', payload: {} }); throw new Error('x'); } } };
    await processDelivery(id, { registry });
    expect(outbox()).toHaveLength(0);
  });

  test('transactional handlers take advisory locks (PR lock before issue lock)', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    await processDelivery(id);
    const locks = db.$state.locks;
    expect(locks[0]).toMatch(/^pr:/);
    expect(locks[1]).toMatch(/^issue:/);
  });
});
