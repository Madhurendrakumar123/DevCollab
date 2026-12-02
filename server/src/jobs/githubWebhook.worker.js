// Processes persisted GitHub webhook deliveries.
//  - A BullMQ worker takes the low-latency path (job = delivery id; the database row is the source of truth).
//  - A sweeper re-drives anything the queue did not finish: enqueue failures, backoff retries, crashed workers (expired
//    leases), and Redis loss. Retries are database-driven (WebhookDelivery.status/nextAttemptAt), not BullMQ attempts.
// Both go through processor.processDelivery, whose compare-and-set claim makes concurrent execution safe.
const { Worker } = require('bullmq');
const { getRedis } = require('../config/redis');
const logger = require('../config/logger');
const processor = require('../modules/github/webhook.processor');
const store = require('../modules/github/webhook.repository');
const cfg = require('../modules/github/webhook.config');
const { startLoop } = require('./loop');

// Jobs queued by the previous version carried the whole payload: persist them first so nothing in flight is lost on deploy.
async function ensurePersisted(job) {
  const { deliveryId, event, payload } = job.data || {};
  if (!deliveryId || !payload || (await store.find(deliveryId))) return;
  await store.receive({ deliveryId, event, action: payload.action ?? null, installationId: null, payload, payloadHash: 'legacy-job' });
}

async function handleJob(job) {
  await ensurePersisted(job);
  const result = await processor.processDelivery(job.data.deliveryId);
  logger.info({ job: job.id, deliveryId: job.data.deliveryId, status: result.status }, 'github webhook job finished');
  return result; // RETRY / FAILED are recorded on the delivery and re-driven by the sweeper; they are not BullMQ failures
}

async function sweep() {
  const due = await store.findDue(new Date(), 25);
  for (const { deliveryId } of due) await processor.processDelivery(deliveryId);
  return due.length >= 25; // more work waiting: go again immediately
}

function start() {
  const stops = [];
  const connection = getRedis();
  let worker = null;
  if (connection) {
    worker = new Worker('githubWebhook', handleJob, { connection, concurrency: cfg.concurrency });
    worker.on('error', (err) => logger.warn({ err: err.message }, 'githubWebhook worker error')); // unhandled 'error' would crash the process
    worker.on('failed', (job, err) => logger.error({ job: job?.id, err: err.message }, 'github webhook job failed (sweeper will re-drive)'));
  }
  const sweeper = startLoop('githubWebhook.sweep', sweep, cfg.sweepMs);
  const janitor = startLoop('githubWebhook.purge', async () => { await store.purge(); return false; }, 3_600_000);
  stops.push(sweeper, janitor);
  return { worker, close: async () => { await Promise.all([...stops.map((s) => s.close()), worker?.close()]); } };
}
module.exports = { start, handleJob, sweep };
