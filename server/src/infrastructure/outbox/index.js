// Public API of the transactional outbox.
//   await prisma.$transaction(async (tx) => { ...business writes...; await outbox.enqueue(tx, {...}); });
// The row commits (or rolls back) together with the business change; jobs/outbox.worker.js publishes it afterwards.
const repo = require('./outbox.repository');
const dispatcher = require('./outbox.dispatcher');
const outboxEvents = require('./outbox.events');

module.exports = {
  enqueue: (db, event) => repo.create(db, event),
  enqueueMany: (db, events) => repo.createMany(db, events),
  // Convenience builders for the event types the dispatcher understands.
  realtime: (orgId, event, payload) => ({ type: 'realtime.org', payload: { orgId, event, payload: JSON.parse(JSON.stringify(payload ?? {})) } }),
  revokeRealtime: outboxEvents.revokeRealtime, // see outbox.events.js
  invalidateCache: (key) => ({ type: 'cache.invalidate', payload: { key } }),
  dispatchNotification: (notificationId) => ({ type: 'notification.dispatch', payload: { notificationId } }),
  dispatchBatch: dispatcher.dispatchBatch,
  purge: dispatcher.purge,
};
