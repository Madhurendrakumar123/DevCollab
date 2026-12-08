const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const corsOptions = require('../../config/cors');
const prisma = require('../database/prisma');
const realtime = require('./realtime');
const logger = require('../../config/logger');
const { getRedis } = require('../../config/redis');

let io = null;
// Safety net for MISSED revocations. Redis Pub/Sub is fire-and-forget: if this instance's subscription was down when a
// `membership.revoked` message was published, the publish still succeeded (and the outbox row was marked delivered), so
// nothing would ever remove the already-connected sockets. Every instance therefore periodically, and after every
// subscriber (re)connect, checks ITS OWN sockets against the memberships table and evicts the ones without a membership.
// Cost: one indexed query per organization that currently has local sockets (userIds batched in chunks).
const RECONCILE_CHUNK = 500;
let reconcileTimer = null; let reconciling = false; let rerunRequested = false;
const reconcileIntervalMs = () => { const v = Number.parseInt(process.env.REALTIME_RECONCILE_INTERVAL_MS, 10); return Number.isNaN(v) ? 60000 : v; }; // 0 disables the timer

async function reconcileRooms() {
  const server = io;
  if (!server) return { checked: 0, evicted: 0, errors: 0 };
  if (reconciling) { rerunRequested = true; return { checked: 0, evicted: 0, errors: 0, skipped: true }; } // a run already in flight may have read the DB before the change that triggered this request: run once more afterwards
  reconciling = true;
  const result = { checked: 0, evicted: 0, errors: 0 };
  try {
    // Snapshot first (leave() mutates the room sets): orgId -> userIds that have a local socket in that org's room.
    const byOrg = new Map();
    for (const [name, ids] of server.sockets.adapter.rooms) {
      if (!name.startsWith('org:')) continue;
      const orgId = name.slice(4); const users = new Set();
      for (const id of [...ids]) {
        const socket = server.sockets.sockets.get(id);
        const userId = socket?.data?.userId;
        if (userId) users.add(userId); else if (socket) socket.leave(name); // a socket without an identity must not sit in a tenant room
      }
      if (users.size) byOrg.set(orgId, [...users]);
    }
    for (const [orgId, userIds] of byOrg) {
      try {
        for (let i = 0; i < userIds.length; i += RECONCILE_CHUNK) {
          const chunk = userIds.slice(i, i + RECONCILE_CHUNK);
          const rows = await prisma.membership.findMany({ where: { organizationId: orgId, userId: { in: chunk } }, select: { userId: true } });
          const members = new Set(rows.map((r) => r.userId));
          result.checked += chunk.length;
          for (const userId of chunk) {
            if (members.has(userId)) continue;
            const n = realtime.evictFromOrgRoom(server, orgId, userId);
            if (n) { result.evicted += n; logger.info({ orgId, userId, sockets: n }, 'reconciliation evicted sockets of a non-member'); }
          }
        }
      } catch (e) { // fail safe: never evict on a database error; the next run retries
        result.errors += 1; logger.warn({ err: e.message, orgId }, 'socket reconciliation failed for organization');
      }
    }
    return result;
  } finally {
    reconciling = false;
    if (rerunRequested) { rerunRequested = false; setImmediate(() => reconcileRooms().catch((e) => logger.warn({ err: e.message }, 'socket reconciliation failed'))); }
  }
}

function initSocket(httpServer) {
  io = new Server(httpServer, { cors: corsOptions });
  io.use((socket, next) => {
    try {
      socket.user = jwt.verify(socket.handshake.auth?.token, env.JWT_ACCESS_SECRET);
      socket.data.userId = socket.user.sub; // read by realtime.evictFromOrgRoom (also visible on remote sockets)
      next();
    } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (socket) => {
    // Clients join an org room only if they are a member. Membership is checked here AND revoked later:
    // removing a member enqueues a `realtime.revoke` outbox event, which makes every API instance call
    // realtime.evictFromOrgRoom for that user (see membership.service.remove).
    const isMember = (orgId) => prisma.membership.findUnique({ where: { userId_organizationId: { userId: socket.user.sub, organizationId: orgId } } });
    socket.on('org:join', async (orgId, ack) => {
      try {
        if (typeof orgId !== 'string' || !orgId) return ack?.({ ok: false });
        if (!(await isMember(orgId))) return ack?.({ ok: false });
        socket.join(`org:${orgId}`);
        // Race: the member may have been removed (and the revocation already delivered, finding nobody in the room)
        // between the check above and join(). The removal is committed before its revocation is published, so a second
        // look AFTER joining either sees the removal (and we leave again) or the revocation arrives after we joined.
        if (!(await isMember(orgId))) { socket.leave(`org:${orgId}`); return ack?.({ ok: false }); }
        ack?.({ ok: true });
      } catch (e) { logger.warn({ err: e.message }, 'org:join failed'); ack?.({ ok: false }); }
    });
  });
  realtime.attach(io, { onResync: reconcileRooms });
  if (reconcileTimer) clearInterval(reconcileTimer);
  const every = reconcileIntervalMs();
  reconcileTimer = null;
  if (every > 0) { reconcileTimer = setInterval(() => reconcileRooms().catch((e) => logger.warn({ err: e.message }, 'socket reconciliation failed')), every); reconcileTimer.unref?.(); } // cross-process delivery: events published by workers reach this instance's sockets
  return io;
}
// Used synchronously by request handlers (issue events). Without Redis: direct emit to this process's sockets.
// With Redis: publish on the shared channel instead, so sockets connected to OTHER API instances receive it too (every
// instance's subscriber, this one included, emits into the org room; see realtime.js). If the publish fails, fall back to
// a local emit so a Redis hiccup never silences the instance that handled the request.
// Reliable (retried) delivery for events written inside a transaction goes through the outbox -> realtime.publishToOrg.
function emitToOrg(orgId, event, payload) {
  if (!io) return;
  const local = () => io.to(`org:${orgId}`).emit(event, payload);
  if (!getRedis()) return local();
  realtime.publishToOrg(orgId, event, payload).catch((e) => { logger.warn({ err: e.message, event }, 'cross-instance emit failed; emitting locally'); local(); });
}
module.exports = { initSocket, emitToOrg, reconcileRooms };
