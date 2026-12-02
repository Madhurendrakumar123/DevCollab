jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({ handleInstallationEvent: async () => ({ removed: true }), handleInstallationRepositories: async () => ({ added: 0 }) })); // owned by another part; stubbed at the boundary
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({ GITHUB_WEBHOOK_SECRET: 's3cret', NODE_ENV: 'test' }));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));
jest.mock('bullmq', () => ({ Queue: class { constructor(name) { return { add: (...a) => (require('../support/mocks').state.queues[name]?.add || (async () => ({})))(...a) }; } }, Worker: class { constructor(name, fn, opts) { this.name = name; this.fn = fn; this.opts = opts; this.listeners = {}; this.closed = false; require('../support/mocks').state.workers.push(this); } on(e, f) { this.listeners[e] = f; } async close() { this.closed = true; } } }));
const crypto = require('crypto');
const { db, seedTenant, prPayload, pushPayload, uid } = require('../support/fixtures');
const mocks = require('../support/mocks');
const controller = require('../../src/modules/github/webhook.controller');
const { HANDLED_EVENTS } = require('../../src/modules/github/webhook.validation');
const handlers = require('../../src/modules/github/webhook.handlers');

let tenant;
beforeEach(() => { db.$reset(); mocks.reset(); tenant = seedTenant(); });

// Calls the Express handler directly with a signed raw body, like express.raw() would hand it over.
async function post(payload, { event = 'pull_request', delivery = uid(), secret = 's3cret', raw, headers = {} } = {}) {
  const body = Buffer.from(raw ?? JSON.stringify(payload));
  const req = { body, headers: { 'x-github-event': event, 'x-github-delivery': delivery, 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex'), ...headers } };
  return new Promise((resolve) => {
    const res = { status(c) { this.code = c; return this; }, json(b) { resolve({ status: this.code, body: b, delivery }); } };
    controller(req, res, (err) => resolve({ status: err.status || 500, error: err, delivery }));
  });
}
const rows = () => db.$table('webhookDelivery');
const queueWith = (add) => { mocks.state.redis = mocks.makeRedis(); mocks.state.queues.githubWebhook = { add }; };

describe('authentication and validation', () => {
  test('rejects a wrong secret, a tampered body and a missing signature with 401 and stores nothing', async () => {
    expect((await post(prPayload(tenant, 'opened'), { secret: 'wrong' })).status).toBe(401);
    expect((await post(prPayload(tenant, 'opened'), { headers: { 'x-hub-signature-256': undefined } })).status).toBe(401);
    const r = await post(prPayload(tenant, 'opened'), { headers: { 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64) } });
    expect(r.status).toBe(401);
    expect(rows()).toHaveLength(0);
  });

  test('a valid signature but unusable headers is 400 (checked only after authentication)', async () => {
    expect((await post({}, { delivery: 'x' })).status).toBe(400);
    expect((await post({}, { event: 'Bad Event!' })).status).toBe(400);
    expect((await post({}, { delivery: 'a:b:c:d:e:f:g:h' })).status).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  test('a valid signature over invalid JSON or a non-object is 400, never 500', async () => {
    expect((await post(null, { raw: '{not json' })).status).toBe(400);
    expect((await post(null, { raw: '[1,2]' })).status).toBe(400);
    expect((await post(null, { raw: 'null' })).status).toBe(400);
  });

  test('ping is answered, unhandled events are acknowledged and ignored without storing them', async () => {
    expect(await post({ zen: 'x' }, { event: 'ping' })).toMatchObject({ status: 200, body: { pong: true } });
    expect(await post({}, { event: 'star' })).toMatchObject({ status: 202, body: { ignored: true } });
    expect(rows()).toHaveLength(0);
  });

  test('the handled-event list and the handler registry cannot drift apart', () => {
    expect([...HANDLED_EVENTS].sort()).toEqual(Object.keys(handlers).sort());
  });
});

describe('persist before processing', () => {
  test('the delivery row exists (RECEIVED) at the moment the job is enqueued; the job carries only the id', async () => {
    let seen;
    queueWith(async (name, data, opts) => { seen = { row: rows().find((r) => r.deliveryId === data.deliveryId), data, opts }; });
    const r = await post(prPayload(tenant, 'opened'));
    expect(r).toMatchObject({ status: 202, body: { accepted: true, queued: true, duplicate: false } });
    expect(seen.row).toMatchObject({ status: 'RECEIVED', event: 'pull_request', action: 'opened' });
    expect(seen.row.payload.pull_request.number).toBe(7);
    expect(Object.keys(seen.data)).toEqual(['deliveryId']);
    expect(seen.opts).toMatchObject({ jobId: r.delivery, attempts: 1 });
    expect(seen.row.payloadHash).toHaveLength(64);
  });

  test('if the row cannot be persisted the request fails with 503 so GitHub does not consider it delivered', async () => {
    const add = mocks.makeRedis() && (async () => { throw new Error('should not enqueue'); });
    queueWith(add);
    db.$state.hooks.push((t, op) => { if (t === 'webhookDelivery' && op === 'create') throw new Error('db down'); });
    const r = await post(prPayload(tenant, 'opened'));
    expect(r.status).toBe(503);
    expect(rows()).toHaveLength(0);
  });

  test('a queue failure does not lose the delivery: still 202, row stays RECEIVED for the sweeper', async () => {
    queueWith(async () => { throw new Error('redis down'); });
    const r = await post(prPayload(tenant, 'opened'));
    expect(r).toMatchObject({ status: 202, body: { accepted: true, queued: false, deferred: true } });
    expect(rows()[0].status).toBe('RECEIVED');
  });

  test('without Redis the delivery is processed inline after being persisted', async () => {
    const r = await post(prPayload(tenant, 'opened', { branch: 'dev-1-x' }));
    expect(r).toMatchObject({ status: 202, body: { queued: false, status: 'PROCESSED' } });
    expect(rows()[0].status).toBe('PROCESSED');
    expect(db.$table('pullRequest')).toHaveLength(1);
  });

  test('inline processing failure is contained: 202 and the delivery is left for retry', async () => {
    db.$state.hooks.push((t, op) => { if (t === 'pullRequest' && op === 'upsert') throw new Error('boom'); });
    const r = await post(prPayload(tenant, 'opened'));
    expect(r.status).toBe(202);
    expect(rows()[0]).toMatchObject({ status: 'RETRY', attempts: 1 });
  });
});

describe('duplicate deliveries', () => {
  test('GitHub redelivery of a processed delivery: acknowledged, not stored again, not processed again', async () => {
    const delivery = uid();
    await post(prPayload(tenant, 'opened'), { delivery });
    const effects = db.$table('activity').length;
    const r = await post(prPayload(tenant, 'opened'), { delivery });
    expect(r.body).toMatchObject({ accepted: true, duplicate: true, status: 'PROCESSED' });
    expect(rows()).toHaveLength(1);
    expect(db.$table('activity')).toHaveLength(effects);
  });

  test('simultaneous identical deliveries: the UNIQUE constraint yields exactly one row and one processing run', async () => {
    const delivery = uid(); const payload = prPayload(tenant, 'opened');
    const results = await Promise.all(Array.from({ length: 8 }, () => post(payload, { delivery })));
    expect(results.every((r) => r.status === 202)).toBe(true);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].attempts).toBe(1);
    expect(db.$table('pullRequest')).toHaveLength(1);
    expect(results.filter((r) => r.body.duplicate === false)).toHaveLength(1);
  });

  test('a duplicate id with a DIFFERENT body keeps the original', async () => {
    const delivery = uid();
    await post(prPayload(tenant, 'opened', { title: 'original' }), { delivery });
    await post(prPayload(tenant, 'opened', { title: 'tampered' }), { delivery });
    expect(rows()[0].payload.pull_request.title).toBe('original');
    expect(db.$table('pullRequest')[0].title).toBe('original');
  });

  test('a duplicate of a pending delivery is re-enqueued (queue loss recovery)', async () => {
    const adds = [];
    queueWith(async (n, d) => { adds.push(d.deliveryId); });
    const delivery = uid();
    await post(prPayload(tenant, 'opened'), { delivery });
    await post(prPayload(tenant, 'opened'), { delivery });
    expect(adds).toEqual([delivery, delivery]);
    expect(rows()).toHaveLength(1);
  });

  test('a "Redeliver" in GitHub of a dead-lettered delivery revives it', async () => {
    queueWith(async () => ({}));
    const delivery = uid();
    await post(prPayload(tenant, 'opened'), { delivery });
    Object.assign(rows()[0], { status: 'FAILED', attempts: 8 });
    const r = await post(prPayload(tenant, 'opened'), { delivery });
    expect(r.body.duplicate).toBe(true);
    expect(rows()[0]).toMatchObject({ status: 'RETRY', attempts: 0 });
  });

  test('NUL characters in a payload do not make a delivery unstorable', async () => {
    const p = pushPayload(tenant, { branch: 'dev-1-x', commits: [{ i: 1, message: 'bad\u0000byte' }] });
    const r = await post(p, { event: 'push' });
    expect(r.status).toBe(202);
    expect(rows()[0].payload.commits[0].message).toBe('badbyte');
  });
});
