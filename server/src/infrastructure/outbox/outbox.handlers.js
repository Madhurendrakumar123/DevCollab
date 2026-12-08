// event type -> publisher. A handler MUST throw if it could not deliver; resolving means "delivered".
const realtime = require('../sockets/realtime');
const cache = require('../cache/cache.service');
const prisma = require('../database/prisma');

class PermanentOutboxError extends Error {
  constructor(message) { super(message); this.name = 'PermanentOutboxError'; this.permanent = true; }
}

module.exports = {
  PermanentOutboxError,
  handlers: {
    'realtime.org': (p, { eventId }) => {
      if (!p || typeof p.orgId !== 'string' || typeof p.event !== 'string') throw new PermanentOutboxError('malformed realtime.org payload');
      return realtime.publishToOrg(p.orgId, p.event, p.payload, { eventId });
    },
    // Written in the same transaction as a membership removal: drops that user's sockets out of the org room on every
    // API instance. Idempotent (leaving a room twice is a no-op), so at-least-once delivery is safe.
    'realtime.revoke': (p, { eventId }) => {
      if (!p || typeof p.orgId !== 'string' || !p.orgId || (p.userId != null && typeof p.userId !== 'string')) throw new PermanentOutboxError('malformed realtime.revoke payload');
      return realtime.publishRevocation(p.orgId, p.userId ?? null, { eventId });
    },
    // Written by comments/comment.service.js (Part 6) in the same transaction as the comment:
    // { organizationId, issueId, comment } -> the same { issueId, comment } body the old direct emit sent to the org room.
    'comment:created': (p, { eventId }) => {
      if (!p || typeof p.organizationId !== 'string' || typeof p.issueId !== 'string') throw new PermanentOutboxError('malformed comment:created payload');
      return realtime.publishToOrg(p.organizationId, 'comment:created', { issueId: p.issueId, comment: p.comment }, { eventId });
    },
    // Written in the same transaction as a notification created with notify(..., { tx }). Runs after commit:
    // emits the 'created' event and sends the email (notification.service.dispatch never throws).
    'notification.dispatch': async (p) => {
      if (!p || typeof p.notificationId !== 'string') throw new PermanentOutboxError('malformed notification.dispatch payload');
      const n = await prisma.notification.findUnique({ where: { id: p.notificationId } });
      if (n) await require('../../modules/notifications/notification.service').dispatch(n); // lazy: avoids a load-time cycle
    },
    'cache.invalidate': async (p) => {
      if (!p || typeof p.key !== 'string') throw new PermanentOutboxError('malformed cache.invalidate payload');
      await cache.del(p.key);
    },
  },
};
