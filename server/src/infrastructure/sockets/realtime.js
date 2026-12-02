// Redis <-> Socket.IO bridge.
//
//   publisher (any process: API, worker)  --PUBLISH-->  Redis channel  --SUBSCRIBE-->  every API instance  --emit-->  org room
//
// Without REDIS_URL (single-process dev) the publisher emits straight into the local Socket.IO server.
// A publish that cannot reach any transport THROWS. Callers (the outbox) must never mark such an event as delivered.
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

// Subscriber side: a malformed or unknown message is dropped (and logged); it must never crash the API process.
function handleMessage(io, raw) {
  let m;
  try { m = JSON.parse(raw); validate(m?.orgId, m?.event); } catch (e) { logger.warn({ err: e.message }, 'dropped invalid realtime message'); return false; }
  io.to(room(m.orgId)).emit(m.event, m.payload);
  return true;
}

function attach(io) {
  localIo = io;
  const redis = getRedis();
  if (!redis || subscriber) return;
  subscriber = redis.duplicate();
  subscriber.on('error', (e) => logger.warn({ err: e.message }, 'realtime subscriber error'));
  subscriber.on('message', (_channel, raw) => handleMessage(io, raw));
  subscriber.subscribe(channel()).catch((e) => logger.error({ err: e.message }, 'realtime subscribe failed'));
}

async function close() {
  const s = subscriber; subscriber = null; localIo = null;
  if (s) { try { await s.quit(); } catch { s.disconnect(); } }
}

module.exports = { publishToOrg, attach, close, handleMessage, RealtimeError };
