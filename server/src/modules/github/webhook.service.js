const crypto = require('crypto');
const { HANDLED_EVENTS } = require('./webhook.validation');
const { getQueue } = require('../../infrastructure/queue/queue');
const store = require('./webhook.repository');
const processor = require('./webhook.processor');
const AppError = require('../../shared/errors/AppError');
const logger = require('../../config/logger');

// Hand the (already persisted) delivery to the queue. A queue failure is NOT a delivery failure: the row is durable
// and the sweeper in jobs/githubWebhook.worker.js picks it up. Without Redis the delivery is processed inline.
async function schedule(deliveryId) {
  const queue = getQueue('githubWebhook');
  if (queue) {
    try {
      // jobId = delivery id (dedupes a double enqueue). The job carries only the id: the database is the source of truth.
      await queue.add('process', { deliveryId }, { jobId: deliveryId, attempts: 1, removeOnComplete: { age: 3600 }, removeOnFail: { age: 86_400 } });
      return { queued: true };
    } catch (e) {
      logger.warn({ deliveryId, err: e.message }, 'could not enqueue webhook; sweeper will pick it up');
      return { queued: false, deferred: true };
    }
  }
  try {
    const r = await processor.processDelivery(deliveryId);
    return { queued: false, status: r.status };
  } catch (e) {
    logger.error({ deliveryId, err: e.message }, 'inline webhook processing failed; sweeper will retry');
    return { queued: false, deferred: true };
  }
}

module.exports = {
  schedule,
  // The HTTP handler only persists + acknowledges fast (GitHub gives up after 10s).
  async handle({ event, deliveryId, payload, rawBody }) {
    if (event === 'ping') return { statusCode: 200, body: { pong: true } };
    if (!HANDLED_EVENTS.has(event)) return { statusCode: 202, body: { ignored: true } };

    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const installationId = Number.isSafeInteger(payload?.installation?.id) ? BigInt(payload.installation.id) : null;
    let received;
    try {
      received = await store.receive({ deliveryId, event, action: typeof payload?.action === 'string' ? payload.action : null, installationId, payload, payloadHash });
    } catch (e) {
      // Not persisted => do not acknowledge: a non-2xx lets GitHub show the failure and allow redelivery.
      logger.error({ deliveryId, event, err: e.message }, 'could not persist webhook delivery');
      throw new AppError(503, 'Could not persist webhook delivery', 'UNAVAILABLE');
    }

    const { created, delivery } = received;
    if (!created) {
      if (delivery.payloadHash !== payloadHash) logger.warn({ deliveryId }, 'duplicate delivery id arrived with a different body; keeping the original');
      if (delivery.status === 'PROCESSED' || delivery.status === 'IGNORED') return { statusCode: 202, body: { accepted: true, duplicate: true, deliveryId, status: delivery.status } };
      if (delivery.status === 'FAILED') await store.requeue(deliveryId); // a manual "Redeliver" in GitHub's UI revives a dead-lettered delivery
    }
    const scheduled = await schedule(deliveryId);
    return { statusCode: 202, body: { accepted: true, duplicate: !created, deliveryId, ...scheduled } };
  },
};
