// Regression tests for "a removed member keeps receiving organization events through an already-open socket".
// Real code under test: sockets/socket.js (auth + org:join), sockets/realtime.js (revocation bridge),
// outbox handler 'realtime.revoke', memberships/membership.service.js. Socket.IO itself is replaced by the in-memory
// model in tests/support/fakeSocketIo.js (no network); membership data lives in tests/helpers/fakePrisma.js.
jest.mock('socket.io', () => ({ Server: require('../support/fakeSocketIo').FakeServer }));
jest.mock('jsonwebtoken', () => ({ verify: (t) => { if (typeof t !== 'string' || !t.startsWith('tok:')) throw new Error('bad token'); return { sub: t.slice(4) }; } }));
jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
jest.mock('../../src/config/logger', () => ({ info() {}, warn() {}, error() {} }));
jest.mock('../../src/config/env', () => ({
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  CLIENT_URL: 'http://localhost:5173',
  REALTIME_CHANNEL: 'devcollab:realtime',
  REALTIME_PUBLISH_TIMEOUT_MS: 5000,
  REALTIME_RECONCILE_INTERVAL_MS: 0,
}));
jest.mock('../../src/config/redis', () => ({ getRedis: () => require('../support/mocks').state.redis }));

const fake = require('../helpers/fakePrisma');
const mocks = require('../support/mocks');
const env = require('../../src/config/env');
const realtime = require('../../src/infrastructure/sockets/realtime');
const { initSocket, emitToOrg, reconcileRooms } = require('../../src/infrastructure/sockets/socket');
const membershipService = require('../../src/modules/memberships/membership.service');
const { handlers, PermanentOutboxError } = require('../../src/infrastructure/outbox/outbox.handlers');
const { state, seed } = fake;

let io; let A; let B; let owner; let alice; let bob; let carol; let mAlice; let mBob;
const token = (u) => `tok:${u.id}`;
const open = async (user, ...orgs) => { const s = await io.connect(token(user)); for (const o of orgs) expect(await s.clientEmit('org:join', o.id)).toEqual({ ok: true }); return s; };
const orgEvents = (s) => s.eventsOf('issue:updated');
// Publishes what the outbox worker would publish for every committed-but-not-yet-delivered outbox row.
const drainOutbox = async () => {
  for (const e of state.rows.outboxEvent.filter((x) => !x.delivered)) { await handlers[e.type](e.payload, { eventId: e.id }); e.delivered = true; }
};

beforeEach(async () => {
  env.REALTIME_RECONCILE_INTERVAL_MS = 0; // tests drive reconciliation explicitly
  fake.reset(); mocks.reset(); await realtime.close();
  io = initSocket({}); // FakeServer (socket.io is mocked); also registers it as the local realtime transport
  A = seed.org({ name: 'A' }); B = seed.org({ name: 'B' });
  [owner, alice, bob, carol] = [0, 1, 2, 3].map(() => seed.user());
  seed.member(A.id, owner.id, 'OWNER'); mAlice = seed.member(A.id, alice.id, 'MEMBER'); mBob = seed.member(A.id, bob.id, 'MEMBER');
  seed.member(B.id, alice.id, 'MEMBER'); seed.member(B.id, carol.id, 'OWNER');
});

describe('authentication and joining (existing behaviour must keep working)', () => {
  test('a connection with an invalid token is rejected at the handshake', async () => {
    await expect(io.connect('garbage')).rejects.toThrow('unauthorized');
    await expect(io.connect(undefined)).rejects.toThrow('unauthorized');
  });
  test('a member joins the room of their organization; a non-member does not', async () => {
    const s = await io.connect(token(bob));
    expect(await s.clientEmit('org:join', A.id)).toEqual({ ok: true });
    expect(await s.clientEmit('org:join', B.id)).toEqual({ ok: false }); // bob is not in B
    expect(await s.clientEmit('org:join', 42)).toEqual({ ok: false });
    expect(s.inRooms).toEqual([`org:${A.id}`]);
  });
  test('legitimate members receive organization events', async () => {
    const s = await open(bob, A);
    emitToOrg(A.id, 'issue:updated', { id: 'i1' });
    expect(orgEvents(s)).toEqual([{ id: 'i1' }]);
  });
  test('RACE: a member removed between the membership check and join() ends up outside the room', async () => {
    const s = await io.connect(token(bob));
    const orig = fake.prisma.membership.findUnique; let calls = 0;
    fake.prisma.membership.findUnique = async (a) => {
      const r = await orig(a);
      calls += 1;
      if (calls === 1) state.rows.membership = state.rows.membership.filter((m) => m.id !== mBob.id); // removal commits right after the first check
      return r;
    };
    try { expect(await s.clientEmit('org:join', A.id)).toEqual({ ok: false }); } finally { fake.prisma.membership.findUnique = orig; }
    expect(s.inRooms).toEqual([]);
  });
});

describe('membership removal revokes live socket access (single process, no Redis)', () => {
  test('VERIFIED BUG: without any revocation the removed member keeps receiving (documents the original behaviour)', async () => {
    const s = await open(alice, A);
    state.rows.membership = state.rows.membership.filter((m) => m.id !== mAlice.id); // removal that bypasses the service
    emitToOrg(A.id, 'issue:updated', { id: 'secret' });
    expect(orgEvents(s)).toEqual([{ id: 'secret' }]); // nothing evicted the socket
  });

  test('removal by an admin stops events on ALL of the removed user\'s sockets; other members keep receiving', async () => {
    const tab1 = await open(alice, A); const tab2 = await open(alice, A); const bobSock = await open(bob, A);
    emitToOrg(A.id, 'issue:updated', { id: 'before' });
    expect([tab1, tab2, bobSock].map((s) => orgEvents(s).length)).toEqual([1, 1, 1]);

    await membershipService.remove({ userId: owner.id }, A.id, mAlice.id);
    const queued = state.rows.outboxEvent;
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ type: 'realtime.revoke', payload: { orgId: A.id, userId: alice.id } });
    await drainOutbox();

    emitToOrg(A.id, 'issue:updated', { id: 'after' });
    expect(orgEvents(tab1)).toEqual([{ id: 'before' }]);
    expect(orgEvents(tab2)).toEqual([{ id: 'before' }]);
    expect(orgEvents(bobSock)).toEqual([{ id: 'before' }, { id: 'after' }]);
  });

  test('a user who leaves voluntarily is revoked the same way', async () => {
    const s = await open(bob, A);
    await membershipService.remove({ userId: bob.id }, A.id, mBob.id);
    await drainOutbox();
    emitToOrg(A.id, 'issue:updated', { id: 'x' });
    expect(orgEvents(s)).toEqual([]);
  });

  test('only the organization the user was removed from is affected (other memberships keep working)', async () => {
    const s = await open(alice, A, B); // alice is in both organizations
    await membershipService.remove({ userId: owner.id }, A.id, mAlice.id);
    await drainOutbox();
    emitToOrg(A.id, 'issue:updated', { id: 'a-event' });
    emitToOrg(B.id, 'issue:updated', { id: 'b-event' });
    expect(orgEvents(s)).toEqual([{ id: 'b-event' }]);
    expect(s.inRooms).toEqual([`org:${B.id}`]);
  });

  test('the removed user cannot re-join, a fresh socket is refused too', async () => {
    const s = await open(alice, A);
    await membershipService.remove({ userId: owner.id }, A.id, mAlice.id);
    await drainOutbox();
    expect(await s.clientEmit('org:join', A.id)).toEqual({ ok: false });
    const fresh = await io.connect(token(alice));
    expect(await fresh.clientEmit('org:join', A.id)).toEqual({ ok: false });
  });

  test('a rejected removal (403 / last owner / unknown id) queues no revocation and evicts nobody', async () => {
    const s = await open(bob, A);
    await expect(membershipService.remove({ userId: alice.id }, A.id, mBob.id)).rejects.toMatchObject({ status: 403 }); // member removing a member
    await expect(membershipService.remove({ userId: owner.id }, A.id, 'nope')).rejects.toMatchObject({ status: 404 });
    const ownerMembership = state.rows.membership.find((m) => m.userId === owner.id && m.organizationId === A.id);
    await expect(membershipService.remove({ userId: owner.id }, A.id, ownerMembership.id)).rejects.toMatchObject({ status: 400 }); // sole owner
    expect(state.rows.outboxEvent).toHaveLength(0);
    emitToOrg(A.id, 'issue:updated', { id: 'still-here' });
    expect(orgEvents(s)).toEqual([{ id: 'still-here' }]);
  });

  test('role changes do not revoke (a demoted member is still a member)', async () => {
    const s = await open(bob, A);
    await membershipService.changeRole({ userId: owner.id }, A.id, mBob.id, 'VIEWER');
    expect(state.rows.outboxEvent).toHaveLength(0);
    emitToOrg(A.id, 'issue:updated', { id: 'y' });
    expect(orgEvents(s)).toEqual([{ id: 'y' }]);
  });

  test('the revocation is idempotent (at-least-once outbox delivery may repeat it)', async () => {
    const s = await open(alice, A);
    await membershipService.remove({ userId: owner.id }, A.id, mAlice.id);
    const [row] = state.rows.outboxEvent;
    await handlers[row.type](row.payload, { eventId: row.id });
    await handlers[row.type](row.payload, { eventId: row.id });
    expect(s.inRooms).toEqual([]);
  });
});

describe('revocation across API instances (Redis)', () => {
  test('publishing goes to the shared channel and does not evict locally until the message is delivered', async () => {
    mocks.state.redis = mocks.makeRedis();
    const s = await open(alice, A);
    expect(await realtime.publishRevocation(A.id, alice.id, { eventId: 'e1' })).toEqual({ transport: 'redis' });
    const [[ch, raw]] = mocks.state.redis.published;
    expect(ch).toBe('devcollab:realtime');
    expect(JSON.parse(raw)).toMatchObject({ v: 1, type: 'membership.revoked', id: 'e1', orgId: A.id, userId: alice.id });
    expect(s.inRooms).toEqual([`org:${A.id}`]); // eviction happens in the subscriber, like every other realtime event
  });

  test('every instance evicts its own sockets of that user, and only that user in that organization', async () => {
    const ioA = io; const a1 = await open(alice, A); const bobA = await open(bob, A); // sockets on instance 1
    const ioB = initSocket({}); io = ioB; // a second API process: its own Socket.IO server with the real connection handlers
    const a2 = await open(alice, A, B); const bobB = await open(bob, A); // sockets on instance 2
    expect(ioB).not.toBe(ioA);
    mocks.state.redis = mocks.makeRedis();
    await realtime.publishRevocation(A.id, alice.id);
    const raw = mocks.state.redis.published[0][1];
    expect(realtime.handleMessage(ioA, raw)).toBe(true); // what each instance's Redis subscriber does
    expect(realtime.handleMessage(ioB, raw)).toBe(true);
    expect(a1.inRooms).toEqual([]);
    expect(a2.inRooms).toEqual([`org:${B.id}`]);
    expect(bobA.inRooms).toEqual([`org:${A.id}`]);
    expect(bobB.inRooms).toEqual([`org:${A.id}`]);
  });

  test('attach() wires the subscriber: a message arriving from Redis evicts the sockets of this instance', async () => {
    mocks.state.redis = mocks.makeRedis();
    await realtime.close();
    io = initSocket({}); // re-attach with Redis configured -> subscribes
    expect(mocks.state.redis.subs).toEqual(['devcollab:realtime']);
    const s = await open(alice, A);
    mocks.state.redis.handlers.message('devcollab:realtime', JSON.stringify({ v: 1, type: 'membership.revoked', orgId: A.id, userId: alice.id }));
    expect(s.inRooms).toEqual([]);
  });

  test('userId = null evicts every socket of the organization', async () => {
    const s1 = await open(alice, A); const s2 = await open(bob, A);
    expect(realtime.handleMessage(io, JSON.stringify({ v: 1, type: 'membership.revoked', orgId: A.id, userId: null }))).toBe(true);
    expect([s1.inRooms, s2.inRooms]).toEqual([[], []]);
  });

  test('malformed revocation messages are dropped without evicting anybody', async () => {
    const s = await open(alice, A);
    for (const m of [{ type: 'membership.revoked' }, { type: 'membership.revoked', orgId: 5, userId: 'u' }, { type: 'membership.revoked', orgId: A.id, userId: 7 }, { type: 'membership.revoked', orgId: '', userId: 'u' }]) {
      expect(realtime.handleMessage(io, JSON.stringify(m))).toBe(false);
    }
    expect(s.inRooms).toEqual([`org:${A.id}`]);
  });

  test('a Redis outage makes the publish fail (so the outbox retries instead of marking it delivered)', async () => {
    mocks.state.redis = mocks.makeRedis({ publish: async () => { throw new Error('ECONNRESET'); } });
    await expect(handlers['realtime.revoke']({ orgId: A.id, userId: alice.id }, { eventId: 'e' })).rejects.toThrow('ECONNRESET');
  });
});

describe('emitToOrg (issue events) across instances', () => {
  test('without Redis it emits straight into the local room', async () => {
    const s = await open(bob, A);
    emitToOrg(A.id, 'issue:updated', { id: 'local' });
    expect(orgEvents(s)).toEqual([{ id: 'local' }]);
  });
  test('with Redis it publishes on the shared channel (so other instances get it) and does not also emit locally', async () => {
    mocks.state.redis = mocks.makeRedis();
    const s = await open(bob, A);
    emitToOrg(A.id, 'issue:updated', { id: 'shared' });
    await new Promise((r) => setImmediate(r));
    expect(mocks.state.redis.published).toHaveLength(1);
    expect(JSON.parse(mocks.state.redis.published[0][1])).toMatchObject({ orgId: A.id, event: 'issue:updated', payload: { id: 'shared' } });
    expect(orgEvents(s)).toEqual([]); // delivered by this instance's subscriber, not twice
  });
  test('if the Redis publish fails the event is still delivered to this instance', async () => {
    mocks.state.redis = mocks.makeRedis({ publish: async () => { throw new Error('ECONNRESET'); } });
    const s = await open(bob, A);
    emitToOrg(A.id, 'issue:updated', { id: 'fallback' });
    await new Promise((r) => setImmediate(r));
    expect(orgEvents(s)).toEqual([{ id: 'fallback' }]);
  });
});

// Redis Pub/Sub is at-most-once: a subscriber that is disconnected while a revocation is published never sees it, yet the
// publish itself succeeds and the outbox row is marked processed. The recovery path is reconciliation against the
// database: on subscriber (re)connect and on a timer, every instance checks its own sockets against memberships.
describe('missed revocation: subscriber outage and recovery', () => {
  const removeAndPublishWhileSubscriberIsDown = async (user, membership) => {
    await membershipService.remove({ userId: owner.id }, A.id, membership.id);
    // The outbox worker publishes; Redis accepts it (nobody is listening on this instance), so the row is marked delivered.
    await drainOutbox();
    expect(mocks.state.redis.published).toHaveLength(1);
    // ...and this instance's subscriber, being disconnected, never calls handleMessage.
  };

  test('PROBLEM: after the message is missed the removed user is still in the room (pub/sub alone cannot recover)', async () => {
    mocks.state.redis = mocks.makeRedis();
    const s = await open(alice, A);
    await removeAndPublishWhileSubscriberIsDown(alice, mAlice);
    emitToOrg(A.id, 'issue:updated', { id: 'leak' }); // local emit path used when publish fails / direct delivery
    expect(s.inRooms).toEqual([`org:${A.id}`]);
  });

  test('reconnecting the subscriber triggers reconciliation, which evicts the user whose revocation was missed', async () => {
    mocks.state.redis = mocks.makeRedis();
    await realtime.close(); io = initSocket({}); // attach with Redis: registers the subscriber
    const gone = await open(alice, A, B); const stays = await open(bob, A);
    await removeAndPublishWhileSubscriberIsDown(alice, mAlice);
    expect(gone.inRooms).toContain(`org:${A.id}`); // still subscribed: the message was lost
    mocks.state.redis.handlers.ready(); // ioredis emits 'ready' after reconnecting
    await new Promise((r) => setTimeout(r, 20));
    expect(gone.inRooms).toEqual([`org:${B.id}`]); // evicted from A only
    expect(stays.inRooms).toEqual([`org:${A.id}`]);
  });

  test('reconcileRooms() evicts exactly the sockets whose user has no membership and leaves legitimate ones', async () => {
    const t1 = await open(alice, A, B); const t2 = await open(alice, A); const b = await open(bob, A); const c = await open(carol, B);
    state.rows.membership = state.rows.membership.filter((m) => m.id !== mAlice.id); // removed without any revocation message
    expect(await reconcileRooms()).toMatchObject({ evicted: 2 });
    expect([t1.inRooms, t2.inRooms, b.inRooms, c.inRooms]).toEqual([[`org:${B.id}`], [], [`org:${A.id}`], [`org:${B.id}`]]);
  });

  test('a user removed from several organizations is evicted from each', async () => {
    const s = await open(alice, A, B);
    state.rows.membership = state.rows.membership.filter((m) => m.userId !== alice.id);
    await reconcileRooms();
    expect(s.inRooms).toEqual([]);
  });

  test('it never evicts legitimate members and is idempotent', async () => {
    const s = await open(bob, A);
    expect(await reconcileRooms()).toMatchObject({ checked: 1, evicted: 0 });
    expect(await reconcileRooms()).toMatchObject({ evicted: 0 });
    expect(s.inRooms).toEqual([`org:${A.id}`]);
  });

  test('a database error during reconciliation evicts nobody (fail-safe) and the next run recovers', async () => {
    const s = await open(alice, A);
    state.rows.membership = state.rows.membership.filter((m) => m.id !== mAlice.id);
    const orig = fake.prisma.membership.findMany;
    fake.prisma.membership.findMany = async () => { throw new Error('db down'); };
    try { expect(await reconcileRooms()).toMatchObject({ evicted: 0, errors: 1 }); } finally { fake.prisma.membership.findMany = orig; }
    expect(s.inRooms).toEqual([`org:${A.id}`]);
    expect(await reconcileRooms()).toMatchObject({ evicted: 1 });
    expect(s.inRooms).toEqual([]);
  });

  test('the periodic timer reconciles without any Redis message or reconnect', async () => {
    env.REALTIME_RECONCILE_INTERVAL_MS = 20;
    try {
      await realtime.close(); io = initSocket({});
      const s = await open(alice, A);
      state.rows.membership = state.rows.membership.filter((m) => m.id !== mAlice.id);
      await new Promise((r) => setTimeout(r, 120));
      expect(s.inRooms).toEqual([]);
    } finally { env.REALTIME_RECONCILE_INTERVAL_MS = 0; await realtime.close(); io = initSocket({}); }
  });

  test('concurrent runs do not overlap', async () => {
    await open(bob, A);
    const [a, b] = await Promise.all([reconcileRooms(), reconcileRooms()]);
    expect([a.skipped, b.skipped].filter(Boolean)).toHaveLength(1);
  });

  test('a request that arrives while a run is in flight is not lost: one follow-up run happens', async () => {
    const s = await open(alice, A);
    const orig = fake.prisma.membership.findMany; let queries = 0; let skippedResult;
    fake.prisma.membership.findMany = async (a) => {
      queries += 1;
      const stale = await orig(a); // the first run reads the membership BEFORE the removal commits...
      if (queries === 1) {
        state.rows.membership = state.rows.membership.filter((m) => m.id !== mAlice.id); // ...the removal lands...
        skippedResult = await reconcileRooms(); // ...and a reconnect asks for a run while the first is still in flight
      }
      return stale;
    };
    try { await reconcileRooms(); await new Promise((r) => setTimeout(r, 30)); } finally { fake.prisma.membership.findMany = orig; }
    expect(skippedResult.skipped).toBe(true);
    expect(queries).toBe(2); // the follow-up run
    expect(s.inRooms).toEqual([]); // and it evicted: the stale first run alone would have kept the socket
  });
});

describe('outbox handler validation', () => {
  test.each([[null], [{}], [{ orgId: '' }], [{ orgId: A?.id ?? 'x', userId: 5 }]])('malformed payload %j is a permanent error', (p) => {
    expect(() => handlers['realtime.revoke'](p, { eventId: 'e' })).toThrow(PermanentOutboxError);
  });
});
