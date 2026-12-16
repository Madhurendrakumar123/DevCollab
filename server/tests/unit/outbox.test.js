jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({
  GITHUB_WEBHOOK_SECRET: 's3cret',
  NODE_ENV: 'test',
  REALTIME_CHANNEL: 'devcollab:realtime',
  REALTIME_PUBLISH_TIMEOUT_MS: 5000,
}));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));
const { db } = require('../support/fixtures');
const mocks = require('../support/mocks');
const outbox = require('../../src/infrastructure/outbox');
const dispatcher = require('../../src/infrastructure/outbox/outbox.dispatcher');
const defaults = require('../../src/infrastructure/outbox/outbox.handlers');
const cfg = require('../../src/infrastructure/outbox/outbox.config');
const realtime = require('../../src/infrastructure/sockets/realtime');

beforeEach(() => { db.$reset(); mocks.reset(); });
const rows = () => db.$table('outboxEvent');
const add = (type = 'realtime.org', payload = { orgId: 'o1', event: 'issue:updated', payload: { id: 'i1' } }) => db.$seed('outboxEvent', { type, payload });
const future = (ms) => new Date(Date.now() + ms);

describe('transactional enqueue', () => {
  test('an event commits with its transaction and disappears with a rollback', async () => {
    await db.$transaction(async (tx) => { await outbox.enqueue(tx, outbox.realtime('o1', 'issue:updated', { id: 'a' })); });
    await expect(db.$transaction(async (tx) => { await outbox.enqueue(tx, outbox.realtime('o1', 'issue:updated', { id: 'b' })); throw new Error('rollback'); })).rejects.toThrow('rollback');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].payload.payload.id).toBe('a');
  });
  test('builders produce JSON-safe payloads', () => {
    const e = outbox.realtime('o1', 'issue:updated', { at: new Date('2026-01-01T00:00:00Z') });
    expect(e.payload.payload.at).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('dispatch', () => {
  test('publishes, then marks processed; processed rows are not published again', async () => {
    add(); const published = [];
    const handlers = { 'realtime.org': async (p, meta) => { published.push([p.orgId, meta.eventId]); } };
    expect(await dispatcher.dispatchBatch({ handlers })).toMatchObject({ claimed: 1, published: 1 });
    expect(rows()[0]).toMatchObject({ attempts: 1, lockedBy: null, lastError: null });
    expect(rows()[0].processedAt).toBeTruthy();
    await dispatcher.dispatchBatch({ handlers });
    expect(published).toHaveLength(1);
  });

  test('a failing publisher is NEVER marked processed: retried with backoff, then succeeds', async () => {
    add(); let fail = true; const calls = [];
    const handlers = { 'realtime.org': async () => { calls.push(1); if (fail) throw new Error('redis down'); } };
    const t0 = new Date();
    expect(await dispatcher.dispatchBatch({ handlers, now: () => t0 })).toMatchObject({ claimed: 1, retried: 1, published: 0 });
    expect(rows()[0].processedAt).toBeNull();
    expect(rows()[0].lastError).toContain('redis down');
    expect(rows()[0].availableAt.getTime()).toBeGreaterThan(t0.getTime());
    expect(rows()[0].lockedBy).toBeNull();
    expect((await dispatcher.dispatchBatch({ handlers, now: () => t0 })).claimed).toBe(0);   // backing off
    fail = false;
    const later = future(cfg.backoffCapMs + 1000);
    expect(await dispatcher.dispatchBatch({ handlers, now: () => later })).toMatchObject({ published: 1 });
    expect(rows()[0]).toMatchObject({ attempts: 2, lastError: null });
    expect(calls).toHaveLength(2);
  });

  test('after max attempts the event is dead-lettered (failedAt) and left for inspection', async () => {
    add(); const handlers = { 'realtime.org': async () => { throw new Error('nope'); } };
    let t = new Date(); let s;
    for (let i = 0; i < cfg.maxAttempts; i += 1) { s = await dispatcher.dispatchBatch({ handlers, now: () => t }); t = future((i + 1) * cfg.backoffCapMs * 2); }
    expect(s.deadLettered).toBe(1);
    expect(rows()[0].failedAt).toBeTruthy();
    expect(rows()[0].processedAt).toBeNull();
    expect((await dispatcher.dispatchBatch({ handlers, now: () => future(9e9) })).claimed).toBe(0);
  });

  test('permanent errors and unknown event types dead-letter immediately and are never reported as success', async () => {
    add('realtime.org', { nonsense: true }); add('mystery.type', {});
    const s = await dispatcher.dispatchBatch({});
    expect(s).toMatchObject({ claimed: 2, published: 0, deadLettered: 2 });
    expect(rows().every((r) => r.failedAt && !r.processedAt)).toBe(true);
    expect(rows().map((r) => r.lastError).join()).toContain('no handler');
  });

  test('concurrent dispatchers: every event is published exactly once', async () => {
    for (let i = 0; i < 12; i += 1) add('realtime.org', { orgId: 'o', event: 'issue:updated', payload: { i } });
    const seen = [];
    const handlers = { 'realtime.org': async (p) => { await new Promise((r) => setTimeout(r, 1)); seen.push(p.payload.i); } };
    const results = await Promise.all([1, 2, 3, 4].map(() => dispatcher.dispatchBatch({ handlers })));
    expect(seen.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(results.reduce((n, r) => n + r.published, 0)).toBe(12);
    expect(rows().every((r) => r.processedAt && r.attempts === 1)).toBe(true);
  });

  test('crashed worker: an expired lease is reclaimed, a live lease is respected', async () => {
    const e = add(); const handlers = { 'realtime.org': async () => {} };
    Object.assign(rows()[0], { lockedAt: new Date(), lockedBy: 'alive', attempts: 1 });
    expect((await dispatcher.dispatchBatch({ handlers })).claimed).toBe(0);
    rows()[0].lockedAt = new Date(Date.now() - cfg.leaseMs - 1000);
    expect(await dispatcher.dispatchBatch({ handlers })).toMatchObject({ claimed: 1, published: 1 });
    expect(rows()[0].attempts).toBe(2);
  });

  test('a worker that lost its lease cannot overwrite the new owner (fenced); event stays at-least-once', async () => {
    add();
    const handlers = { 'realtime.org': async () => { rows()[0].lockedBy = 'new-owner'; } };
    expect(await dispatcher.dispatchBatch({ handlers })).toMatchObject({ published: 0, lostLease: 1 });
    expect(rows()[0].processedAt).toBeNull();
    expect(rows()[0].lockedBy).toBe('new-owner');
  });

  test('ordering: due events are claimed oldest-first', async () => {
    const a = add('realtime.org', { orgId: 'o', event: 'issue:updated', payload: { n: 1 } }); a.createdAt = undefined;
    rows()[0].createdAt = new Date(Date.now() - 5000);
    add('realtime.org', { orgId: 'o', event: 'issue:updated', payload: { n: 2 } });
    const seen = []; await dispatcher.dispatchBatch({ handlers: { 'realtime.org': async (p) => { seen.push(p.payload.n); } } });
    expect(seen).toEqual([1, 2]);
  });

  test('backoff is exponential, capped and jittered', () => {
    expect(dispatcher.backoffMs(1, () => 0.5)).toBe(cfg.backoffBaseMs);
    expect(dispatcher.backoffMs(3, () => 0.5)).toBe(cfg.backoffBaseMs * 4);
    expect(dispatcher.backoffMs(40, () => 0.5)).toBe(cfg.backoffCapMs);
  });

  test('purge removes only old PROCESSED rows', async () => {
    add(); add(); add();
    Object.assign(rows()[0], { processedAt: new Date(Date.now() - 30 * 86400000) });
    Object.assign(rows()[1], { processedAt: new Date() });
    await dispatcher.purge();
    expect(rows()).toHaveLength(2);
  });
});

describe('default handlers + realtime bridge (failure must surface)', () => {
  test('Redis publish failure keeps the outbox row pending', async () => {
    mocks.state.redis = mocks.makeRedis({ publish: async () => { throw new Error('READONLY'); } });
    add(); const s = await dispatcher.dispatchBatch({});
    expect(s).toMatchObject({ retried: 1, published: 0 });
    expect(rows()[0].processedAt).toBeNull();
    expect(rows()[0].lastError).toContain('READONLY');
  });

  test('no transport at all (no Redis, no Socket.IO in this process) is a failure, not a silent success', async () => {
    add(); const s = await dispatcher.dispatchBatch({});
    expect(s).toMatchObject({ retried: 1, published: 0 });
    expect(rows()[0].lastError).toContain('no realtime transport');
  });

  test('success path: published to the org channel with an envelope, then processed', async () => {
    mocks.state.redis = mocks.makeRedis(); add(); 
    expect(await dispatcher.dispatchBatch({})).toMatchObject({ published: 1 });
    const [[channel, raw]] = mocks.state.redis.published;
    expect(channel).toBe('devcollab:realtime');
    expect(JSON.parse(raw)).toMatchObject({ v: 1, orgId: 'o1', event: 'issue:updated', payload: { id: 'i1' }, id: rows()[0].id });
  });

  test('cache.invalidate deletes the key via the cache service', async () => {
    const del = []; mocks.state.redis = mocks.makeRedis({ del: async (k) => { del.push(k); } });
    add('cache.invalidate', { key: 'analytics:o1' });
    expect(await dispatcher.dispatchBatch({})).toMatchObject({ published: 1 });
    expect(del).toEqual(['analytics:o1']);
  });
});

describe('default handlers (Part 6 / Part 8 integration)', () => {
  const realtime = require('../../src/infrastructure/sockets/realtime');
  test('comment:created (event type written by comment.service) is published to the org room as { issueId, comment }', async () => {
    const spy = jest.spyOn(realtime, 'publishToOrg').mockResolvedValue({ transport: 'local' });
    await defaults.handlers['comment:created']({ organizationId: 'o1', issueId: 'i1', comment: { id: 'c1' } }, { eventId: 'e1' });
    expect(spy).toHaveBeenCalledWith('o1', 'comment:created', { issueId: 'i1', comment: { id: 'c1' } }, { eventId: 'e1' });
    spy.mockRestore();
  });
  test('comment:created / notification.dispatch with a malformed payload is a permanent (dead-letter) error', () => {
    expect(() => defaults.handlers['comment:created']({}, {})).toThrow(/malformed/);
    return expect(defaults.handlers['notification.dispatch'](null, {})).rejects.toMatchObject({ permanent: true });
  });
});
