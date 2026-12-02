const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const corsOptions = require('../../config/cors');
const prisma = require('../database/prisma');
const realtime = require('./realtime');
const logger = require('../../config/logger');

let io = null;
function initSocket(httpServer) {
  io = new Server(httpServer, { cors: corsOptions });
  io.use((socket, next) => {
    try { socket.user = jwt.verify(socket.handshake.auth?.token, env.JWT_ACCESS_SECRET); next(); }
    catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (socket) => {
    // Clients join an org room only if they are a member.
    socket.on('org:join', async (orgId, ack) => {
      try {
        if (typeof orgId !== 'string' || !orgId) return ack?.({ ok: false });
        const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: socket.user.sub, organizationId: orgId } } });
        if (!m) return ack?.({ ok: false });
        socket.join(`org:${orgId}`);
        ack?.({ ok: true });
      } catch (e) { logger.warn({ err: e.message }, 'org:join failed'); ack?.({ ok: false }); }
    });
  });
  realtime.attach(io); // cross-process delivery: events published by workers reach this instance's sockets
  return io;
}
// Direct, in-process emit (used synchronously by request handlers). Reliable cross-process delivery goes through
// the transactional outbox -> realtime.publishToOrg.
const emitToOrg = (orgId, event, payload) => io?.to(`org:${orgId}`).emit(event, payload);
module.exports = { initSocket, emitToOrg };
