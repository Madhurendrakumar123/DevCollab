// Publishes OutboxEvent rows (realtime events, cache invalidation) after the transaction that created them committed.
// Safe to run in every process: rows are claimed with a compare-and-set, so instances never publish the same row concurrently.
const outbox = require('../infrastructure/outbox');
const cfg = require('../infrastructure/outbox/outbox.config');
const { startLoop } = require('./loop');

function start() {
  const dispatcher = startLoop('outbox.dispatch', async () => {
    const s = await outbox.dispatchBatch();
    return s.claimed >= cfg.batchSize; // full batch => more is probably waiting
  }, cfg.pollMs);
  const janitor = startLoop('outbox.purge', async () => { await outbox.purge(); return false; }, 3_600_000);
  return { close: async () => { await Promise.all([dispatcher.close(), janitor.close()]); } };
}
module.exports = { start };
