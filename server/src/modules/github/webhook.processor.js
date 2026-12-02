// Processes ONE persisted delivery. Guarantees:
//  - only one worker at a time (CAS claim + lease; a zombie worker is fenced out at commit time),
//  - all database effects and the "processed" mark commit atomically (so a crash leaves nothing half-done),
//  - no external I/O inside the transaction (realtime/cache work is written to the outbox and sent after commit),
//  - failures are recorded for retry with backoff, then dead-lettered (FAILED); never silently dropped.
const crypto = require('crypto');
const os = require('os');
const prisma = require('../../infrastructure/database/prisma');
const store = require('./webhook.repository');
const handlers = require('./webhook.handlers');
const cfg = require('./webhook.config');
const logger = require('../../config/logger');

const statusFor = (result) => (result?.ignored ? 'IGNORED' : 'PROCESSED');

async function processDelivery(deliveryId, { now = () => new Date(), registry = handlers } = {}) {
  const token = `${os.hostname()}:${process.pid}:${crypto.randomUUID()}`; // unique per attempt: fences zombies even inside one process
  const delivery = await store.claim(deliveryId, token, now());
  if (!delivery) return { status: 'SKIPPED' }; // already done, not due yet, or owned by another worker

  try {
    const handler = registry[delivery.event];
    let result;
    if (!handler) {
      result = { ignored: 'unhandled event' };
      await store.finalize(prisma, delivery, { status: 'IGNORED', result }, now());
    } else if (handler.transactional) {
      result = await prisma.$transaction(async (tx) => {
        const r = await handler.handle({ tx, payload: delivery.payload, delivery });
        await store.finalize(tx, delivery, { status: statusFor(r), result: r }, now());
        return r;
      }, { timeout: cfg.txTimeoutMs, maxWait: 5000 });
    } else {
      result = await handler.handle({ payload: delivery.payload, delivery });
      await store.finalize(prisma, delivery, { status: statusFor(result), result }, now());
    }
    logger.info({ deliveryId, event: delivery.event, attempts: delivery.attempts, result }, 'github webhook processed');
    return { status: statusFor(result), result };
  } catch (err) {
    if (err instanceof store.LostLeaseError) { logger.warn({ deliveryId }, 'webhook lease lost; rolled back'); return { status: 'LOST_LEASE' }; }
    const outcome = await store.recordFailure(delivery, err, now());
    logger.error({ deliveryId, event: delivery.event, attempts: delivery.attempts, nextStatus: outcome.status, err: err.message }, 'github webhook failed');
    return { status: outcome.status, error: err.message };
  }
}

module.exports = { processDelivery };
