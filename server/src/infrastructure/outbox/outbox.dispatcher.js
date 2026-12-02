// Publishes pending outbox rows. Delivery is AT-LEAST-ONCE: a crash after publishing but before marking the row
// processed re-publishes it, so every consumer (socket clients = cache invalidation, cache.del) must be idempotent.
// Nothing here runs inside a database transaction: claiming and marking are single statements, publishing is outside.
const crypto = require('crypto');
const os = require('os');
const repo = require('./outbox.repository');
const cfg = require('./outbox.config');
const defaults = require('./outbox.handlers');
const logger = require('../../config/logger');

const backoffMs = (attempts, rand = Math.random) => {
  const raw = Math.min(cfg.backoffBaseMs * 2 ** Math.max(0, attempts - 1), cfg.backoffCapMs);
  return Math.round(raw * (0.8 + rand() * 0.4)); // +-20% jitter
};
const describe = (err) => `${err?.name || 'Error'}: ${err?.message || err}`.slice(0, 500);

async function dispatchBatch({ limit = cfg.batchSize, now = () => new Date(), handlers = defaults.handlers } = {}) {
  const summary = { claimed: 0, published: 0, retried: 0, deadLettered: 0, lostLease: 0 };
  const ids = await repo.listDue(now(), cfg.leaseMs, limit);
  for (const { id } of ids) {
    const token = `${os.hostname()}:${process.pid}:${crypto.randomUUID()}`;
    const event = await repo.claim(id, token, now(), cfg.leaseMs);
    if (!event) continue; // another worker won the claim
    summary.claimed += 1;
    try {
      const handler = handlers[event.type];
      if (!handler) throw new defaults.PermanentOutboxError(`no handler for outbox event type "${event.type}"`); // never "succeed" silently
      await handler(event.payload, { eventId: event.id });
      if (await repo.markProcessed(event.id, token, now())) summary.published += 1; else summary.lostLease += 1;
    } catch (err) {
      const dead = err?.permanent === true || event.attempts >= cfg.maxAttempts;
      const ok = await repo.markFailed(event.id, token, { now: now(), retryAt: new Date(now().getTime() + backoffMs(event.attempts)), dead, error: describe(err) });
      if (!ok) summary.lostLease += 1; else if (dead) summary.deadLettered += 1; else summary.retried += 1;
      (dead ? logger.error : logger.warn).call(logger, { outboxId: event.id, type: event.type, attempts: event.attempts, dead, err: err?.message }, 'outbox publish failed');
    }
  }
  return summary;
}

const purge = (days = cfg.retentionDays, now = new Date()) => repo.purgeProcessed(new Date(now.getTime() - days * 86_400_000));

module.exports = { dispatchBatch, purge, backoffMs };
