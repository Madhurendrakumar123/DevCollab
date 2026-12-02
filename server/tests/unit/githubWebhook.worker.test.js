jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({ GITHUB_WEBHOOK_SECRET: 's3cret', NODE_ENV: 'test' }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));
const { db, seedTenant, prPayload, persist, uid } = require('../support/fixtures');
const mocks = require('../support/mocks');
const worker = require('../../src/jobs/githubWebhook.worker');
const outboxWorker = require('../../src/jobs/outbox.worker');
const jobs = require('../../src/jobs');
const cfg = require('../../src/modules/github/webhook.config');

let tenant;
beforeEach(() => { db.$reset(); mocks.reset(); tenant = seedTenant(); });
const row = (id) => db.$table('webhookDelivery').find((d) => d.deliveryId === id);

describe('BullMQ worker wiring (against a stub of the BullMQ API, not real Redis)', () => {
  test('without Redis no BullMQ worker is created, but the sweeper still runs and closes cleanly', async () => {
    const w = worker.start();
    expect(mocks.state.workers).toHaveLength(0);
    await w.close();
  });
  test('with Redis: one worker on the githubWebhook queue, configured concurrency, an error listener, closed on shutdown', async () => {
    mocks.state.redis = mocks.makeRedis();
    const w = worker.start();
    const [bw] = mocks.state.workers;
    expect(bw.name).toBe('githubWebhook');
    expect(bw.opts.concurrency).toBe(cfg.concurrency);
    expect(typeof bw.listeners.error).toBe('function');
    bw.listeners.error(new Error('conn lost')); // must not throw
    await w.close();
    expect(bw.closed).toBe(true);
  });
  test('a job processes its delivery; a failed-and-scheduled-for-retry delivery does NOT fail the job', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    expect((await worker.handleJob({ id, data: { deliveryId: id } })).status).toBe('PROCESSED');
    const id2 = await persist('pull_request', prPayload(tenant, 'opened', { number: 8, branch: 'dev-2-x' }));
    db.$state.hooks.push((t, op) => { if (t === 'pullRequest' && op === 'upsert') throw new Error('boom'); });
    expect((await worker.handleJob({ id: id2, data: { deliveryId: id2 } })).status).toBe('RETRY');
    expect(row(id2).status).toBe('RETRY');
  });
  test('jobs enqueued by the previous version (payload inside the job) are persisted first, so nothing in flight is lost', async () => {
    const id = uid();
    const r = await worker.handleJob({ id, data: { event: 'pull_request', deliveryId: id, payload: prPayload(tenant, 'opened') } });
    expect(r.status).toBe('PROCESSED');
    expect(row(id)).toBeTruthy();
  });
  test('redelivered job for an already processed delivery is a no-op', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened'));
    await worker.handleJob({ id, data: { deliveryId: id } });
    expect((await worker.handleJob({ id, data: { deliveryId: id } })).status).toBe('SKIPPED');
    expect(db.$table('pullRequest')).toHaveLength(1);
  });
});

describe('sweeper (recovery safety net)', () => {
  test('re-drives stale RECEIVED, due RETRY and expired PROCESSING; leaves fresh/not-due ones alone', async () => {
    const mk = async (extra) => { const id = await persist('pull_request', prPayload(tenant, 'opened', { number: Math.floor(Math.random() * 1e6), branch: 'dev-1-x' })); Object.assign(row(id), extra); return id; };
    const old = new Date(Date.now() - 10 * 60_000);
    const staleReceived = await mk({ receivedAt: old });
    const freshReceived = await mk({ receivedAt: new Date() });
    const dueRetry = await mk({ status: 'RETRY', nextAttemptAt: new Date(Date.now() - 1000), attempts: 2 });
    const laterRetry = await mk({ status: 'RETRY', nextAttemptAt: new Date(Date.now() + 3_600_000), attempts: 2 });
    const crashed = await mk({ status: 'PROCESSING', lockedBy: 'dead', lockedAt: old, attempts: 1 });
    const alive = await mk({ status: 'PROCESSING', lockedBy: 'live', lockedAt: new Date(), attempts: 1 });
    await worker.sweep();
    expect([staleReceived, dueRetry, crashed].map((i) => row(i).status)).toEqual(['PROCESSED', 'PROCESSED', 'PROCESSED']);
    expect(row(freshReceived).status).toBe('RECEIVED');
    expect(row(laterRetry).status).toBe('RETRY');
    expect(row(alive)).toMatchObject({ status: 'PROCESSING', lockedBy: 'live' });
  });
  test('sweeper and queue racing on the same delivery still process it once', async () => {
    const id = await persist('pull_request', prPayload(tenant, 'opened')); row(id).receivedAt = new Date(Date.now() - 10 * 60_000);
    await Promise.all([worker.sweep(), worker.handleJob({ id, data: { deliveryId: id } }), worker.sweep()]);
    expect(row(id).attempts).toBe(1);
    expect(db.$table('activity').filter((a) => a.action === 'PR_LINKED')).toHaveLength(1);
    expect(db.$table('pullRequest')).toHaveLength(1);
  });
});

describe('worker registry', () => {
  test('startWorkers starts email, webhook and outbox workers and each can be closed', async () => {
    const started = jobs.startWorkers();
    expect(started.length).toBeGreaterThanOrEqual(2);
    await Promise.all(started.map((w) => w.close()));
  });
  test('the outbox worker publishes pending events in the background and stops on close', async () => {
    mocks.state.redis = mocks.makeRedis();
    db.$seed('outboxEvent', { type: 'realtime.org', payload: { orgId: 'o1', event: 'issue:updated', payload: {} } });
    const w = outboxWorker.start();
    for (let i = 0; i < 50 && !db.$table('outboxEvent')[0].processedAt; i += 1) await new Promise((r) => setTimeout(r, 20));
    await w.close();
    expect(db.$table('outboxEvent')[0].processedAt).toBeTruthy();
    expect(mocks.state.redis.published).toHaveLength(1);
  });
});
