const prisma = require('../database/prisma');

// `db` is a transaction client when called from inside a business transaction (that is the whole point of an outbox).
const create = (db, { type, payload }) => db.outboxEvent.create({ data: { type, payload } });
const createMany = async (db, events) => (events.length ? db.outboxEvent.createMany({ data: events.map(({ type, payload }) => ({ type, payload })) }) : { count: 0 });

const dueWhere = (now, leaseMs) => ({
  processedAt: null, failedAt: null, availableAt: { lte: now },
  OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - leaseMs) } }], // an expired lease = crashed worker
});

module.exports = {
  create, createMany,
  listDue: (now, leaseMs, limit) => prisma.outboxEvent.findMany({ where: dueWhere(now, leaseMs), orderBy: { createdAt: 'asc' }, take: limit, select: { id: true } }),
  // Compare-and-set claim: exactly one concurrent caller gets count === 1. attempts is incremented on claim, so a
  // poison event that keeps crashing its worker still reaches the dead-letter limit.
  async claim(id, token, now, leaseMs) {
    const { count } = await prisma.outboxEvent.updateMany({ where: { id, ...dueWhere(now, leaseMs) }, data: { lockedAt: now, lockedBy: token, attempts: { increment: 1 } } });
    return count === 1 ? prisma.outboxEvent.findUnique({ where: { id } }) : null;
  },
  // Fenced by lockedBy: a worker that lost its lease cannot overwrite the new owner's outcome.
  async markProcessed(id, token, now) {
    const { count } = await prisma.outboxEvent.updateMany({ where: { id, lockedBy: token, processedAt: null }, data: { processedAt: now, lockedAt: null, lockedBy: null, lastError: null } });
    return count === 1;
  },
  async markFailed(id, token, { now, retryAt, dead, error }) {
    const { count } = await prisma.outboxEvent.updateMany({
      where: { id, lockedBy: token, processedAt: null },
      data: { lockedAt: null, lockedBy: null, lastError: error, ...(dead ? { failedAt: now } : { availableAt: retryAt }) },
    });
    return count === 1;
  },
  purgeProcessed: (before) => prisma.outboxEvent.deleteMany({ where: { processedAt: { lt: before } } }),
};
