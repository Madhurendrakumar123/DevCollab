// Redis <-> Socket.IO bridge.
//
//   publisher (any process: API, worker)  --PUBLISH-->  Redis channel  --SUBSCRIBE-->  every API instance  --emit-->  org room
//
// Without REDIS_URL (single-process dev) the publisher emits straight into the local Socket.IO server.
// A publish that cannot reach any transport THROWS. Callers (the outbox) must never mark such an event as delivered.
//
// Besides organization events the same channel carries ONE control message, `membership.revoked`
// ({ orgId, userId|null }): every API instance removes the matching sockets from that organization's room, so a
// member who was removed (or left) stops receiving events on every instance, for every socket they have open.
const { getRedis } = require('../../config/redis');
const logger = require('../../config/logger');
const EV = require('./socketEvents');

const channel = () => process.env.REALTIME_CHANNEL || 'devcollab:realtime';
const timeoutMs = () => Number.parseInt(process.env.REALTIME_PUBLISH_TIMEOUT_MS, 10) || 5000;
const allowedEvents = () => new Set(Object.values(EV));

let localIo = null;
let subscriber = null;

class RealtimeError extends Error {
  constructor(message, { permanent = false } = {}) { super(message); this.name = 'RealtimeError'; this.permanent = permanent; }
}

const room = (orgId) => `org:${orgId}`;
const validate = (orgId, event) => {
  if (typeof orgId !== 'string' || !orgId) throw new RealtimeError('orgId is required', { permanent: true });
  if (!allowedEvents().has(event)) throw new RealtimeError(`unknown realtime event "${event}"`, { permanent: true });
};

const REVOKED = 'membership.revoked';
const validateRevocation = (orgId, userId) => {
  if (typeof orgId !== 'string' || !orgId) throw new RealtimeError('orgId is required', { permanent: true });
  if (userId !== null && userId !== undefined && (typeof userId !== 'string' || !userId)) throw new RealtimeError('userId must be a non-empty string or null', { permanent: true });
};

// Removes this process's sockets from the organization room. userId === null/undefined evicts everybody.
// Only the `org:<id>` room is left: the user's sockets stay connected and keep every OTHER organization's room.
// Uses the synchronous local registries (rooms / sockets maps of Socket.IO v4); cross-process fan-out is done by
// the Redis channel, which makes every instance run this for itself.
function evictFromOrgRoom(io, orgId, userId = null) {
  const r = room(orgId);
  const ids = io?.sockets?.adapter?.rooms?.get(r);
  if (!ids) return 0;
  let evicted = 0;
  for (const id of [...ids]) { // copy: leave() mutates the set we iterate
    const socket = io.sockets.sockets.get(id);
    if (!socket) continue;
    if (userId && socket.data?.userId !== userId) continue;
    socket.leave(r);
    evicted += 1;
  }
  return evicted;
}

// ioredis queues commands while disconnected and (maxRetriesPerRequest: null) never gives up, so without a timeout a
// Redis outage would hang the outbox forever instead of failing and being retried.
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new RealtimeError(`redis publish timed out after ${ms}ms`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function publishToOrg(orgId, event, payload, meta = {}) {
  validate(orgId, event);
  const envelope = { v: 1, id: meta.eventId ?? null, orgId, event, payload, ts: Date.now() };
  const redis = getRedis();
  if (redis) {
    await withTimeout(redis.publish(channel(), JSON.stringify(envelope)), timeoutMs());
    return { transport: 'redis' };
  }
  if (localIo) { localIo.to(room(orgId)).emit(event, payload); return { transport: 'local' }; }
  throw new RealtimeError('no realtime transport available (no Redis and no local Socket.IO server in this process)');
}

// Tells every API instance to drop `userId`'s sockets (all of them, if userId is null) out of the organization room.
async function publishRevocation(orgId, userId = null, meta = {}) {
  validateRevocation(orgId, userId);
  const redis = getRedis();
  if (redis) {
    const envelope = { v: 1, type: REVOKED, id: meta.eventId ?? null, orgId, userId: userId ?? null, ts: Date.now() };
    await withTimeout(redis.publish(channel(), JSON.stringify(envelope)), timeoutMs());
    return { transport: 'redis' };
  }
  if (localIo) { evictFromOrgRoom(localIo, orgId, userId); return { transport: 'local' }; }
  throw new RealtimeError('no realtime transport available (no Redis and no local Socket.IO server in this process)');
}

// Subscriber side: a malformed or unknown message is dropped (and logged); it must never crash the API process.
function handleMessage(io, raw) {
  let m;
  try {
    m = JSON.parse(raw);
    if (m?.type === REVOKED) validateRevocation(m.orgId, m.userId); else validate(m?.orgId, m?.event);
  } catch (e) { logger.warn({ err: e.message }, 'dropped invalid realtime message'); return false; }
  if (m.type === REVOKED) {
    if (!m.orgId) return false; // validateRevocation accepts only strings, but keep the guard explicit
    evictFromOrgRoom(io, m.orgId, m.userId ?? null);
    return true;
  }
  io.to(room(m.orgId)).emit(m.event, m.payload);
  return true;
}

// onResync (optional) is called every time the subscriber becomes ready, i.e. on the first connect AND after every
// reconnect. Pub/Sub is at-most-once: anything published while this instance was disconnected is gone for good, so the
// caller uses it to reconcile its sockets with the database (see socket.js reconcileRooms).
function attach(io, { onResync } = {}) {
  localIo = io;
  const redis = getRedis();
  if (!redis || subscriber) return;
  subscriber = redis.duplicate();
  subscriber.on('error', (e) => logger.warn({ err: e.message }, 'realtime subscriber error'));
  subscriber.on('message', (_channel, raw) => handleMessage(io, raw));
  if (onResync) subscriber.on('ready', () => { try { Promise.resolve(onResync()).catch((e) => logger.warn({ err: e.message }, 'realtime resync failed')); } catch (e) { logger.warn({ err: e.message }, 'realtime resync failed'); } });
  subscriber.subscribe(channel()).catch((e) => logger.error({ err: e.message }, 'realtime subscribe failed'));
}

async function close() {
  const s = subscriber; subscriber = null; localIo = null;
  if (s) { try { await s.quit(); } catch { s.disconnect(); } }
}

module.exports = { publishToOrg, publishRevocation, evictFromOrgRoom, attach, close, handleMessage, RealtimeError };
