// Persistence of webhook deliveries (table WebhookDelivery - see docs/part8-webhooks-realtime.md for the schema request).
// Every state change is a single compare-and-set statement so concurrent workers can never corrupt a delivery.
const prisma = require('../../infrastructure/database/prisma');
const cfg = require('./webhook.config');

class LostLeaseError extends Error {
  constructor(deliveryId) { super(`lease on webhook delivery ${deliveryId} was lost`); this.name = 'LostLeaseError'; }
}

// Postgres jsonb rejects \u0000 inside strings; strip it so one odd commit message cannot make a delivery unstorable.
function stripNulls(v) {
  if (typeof v === 'string') return v.includes('\u0000') ? v.replace(/\u0000/g, '') : v;
  if (Array.isArray(v)) return v.map(stripNulls);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripNulls(x)]));
  return v;
}
// Prisma rejects a bare null for Json columns, so always store an object.
const toJson = (v) => JSON.parse(JSON.stringify(v ?? {}));
const describe = (err) => `${err?.name || 'Error'}: ${err?.message || err}`.slice(0, 500); // never include the payload

const backoffMs = (attempts, rand = Math.random) => {
  const raw = Math.min(cfg.backoffBaseMs * 2 ** Math.max(0, attempts - 1), cfg.backoffCapMs);
  return Math.round(raw * (0.8 + rand() * 0.4));
};

module.exports = {
  LostLeaseError, backoffMs, stripNulls,
  find: (deliveryId) => prisma.webhookDelivery.findUnique({ where: { deliveryId } }),

  // Insert-first dedupe: the UNIQUE(deliveryId) constraint, not an in-memory check, decides who is the duplicate.
  async receive({ deliveryId, event, action, installationId, payload, payloadHash }) {
    try {
      const delivery = await prisma.webhookDelivery.create({ data: { deliveryId, event, action: action ?? null, installationId: installationId ?? null, payload: stripNulls(payload), payloadHash } });
      return { created: true, delivery };
    } catch (e) {
      if (e?.code === 'P2002') {
        const delivery = await prisma.webhookDelivery.findUnique({ where: { deliveryId } });
        if (delivery) return { created: false, delivery };
      }
      throw e;
    }
  },

  // Exactly one caller gets the row. Claimable: due RECEIVED/RETRY, or PROCESSING whose lease expired (crashed worker).
  async claim(deliveryId, token, now = new Date()) {
    const { count } = await prisma.webhookDelivery.updateMany({
      where: {
        deliveryId,
        OR: [
          { status: { in: ['RECEIVED', 'RETRY'] }, nextAttemptAt: { lte: now } },
          { status: 'PROCESSING', lockedAt: { lt: new Date(now.getTime() - cfg.leaseMs) } },
        ],
      },
      data: { status: 'PROCESSING', lockedAt: now, lockedBy: token, attempts: { increment: 1 } },
    });
    return count === 1 ? prisma.webhookDelivery.findUnique({ where: { deliveryId } }) : null;
  },

  // Fenced by (status, lockedBy). Passed a transaction client, the "mark processed" commits atomically with the
  // handler's own writes; if the lease was lost it throws and the whole transaction rolls back.
  async finalize(db, delivery, { status, result }, now = new Date()) {
    const { count } = await db.webhookDelivery.updateMany({
      where: { id: delivery.id, status: 'PROCESSING', lockedBy: delivery.lockedBy },
      data: { status, processedAt: now, lockedAt: null, lockedBy: null, lastError: null, result: toJson(result) },
    });
    if (count !== 1) throw new LostLeaseError(delivery.deliveryId);
  },

  async recordFailure(delivery, err, now = new Date()) {
    const dead = delivery.attempts >= cfg.maxAttempts;
    const { count } = await prisma.webhookDelivery.updateMany({
      where: { id: delivery.id, status: 'PROCESSING', lockedBy: delivery.lockedBy },
      data: { status: dead ? 'FAILED' : 'RETRY', nextAttemptAt: new Date(now.getTime() + backoffMs(delivery.attempts)), lockedAt: null, lockedBy: null, lastError: describe(err) },
    });
    return { recorded: count === 1, status: dead ? 'FAILED' : 'RETRY' };
  },

  // Ops/redelivery: put a dead-lettered delivery back in the queue.
  async requeue(deliveryId, now = new Date()) {
    const { count } = await prisma.webhookDelivery.updateMany({ where: { deliveryId, status: 'FAILED' }, data: { status: 'RETRY', attempts: 0, nextAttemptAt: now, lockedAt: null, lockedBy: null } });
    return count === 1;
  },

  // Safety net used by the sweeper: anything that should have been processed by now but was not.
  findDue: (now = new Date(), limit = 25) => prisma.webhookDelivery.findMany({
    where: {
      OR: [
        { status: 'RECEIVED', receivedAt: { lt: new Date(now.getTime() - cfg.sweepGraceMs) } },
        { status: 'RETRY', nextAttemptAt: { lte: now } },
        { status: 'PROCESSING', lockedAt: { lt: new Date(now.getTime() - cfg.leaseMs) } },
      ],
    },
    orderBy: { receivedAt: 'asc' }, take: limit, select: { deliveryId: true },
  }),

  purge: (now = new Date()) => prisma.webhookDelivery.deleteMany({ where: { status: { in: ['PROCESSED', 'IGNORED'] }, processedAt: { lt: new Date(now.getTime() - cfg.retentionDays * 86_400_000) } } }),
};
