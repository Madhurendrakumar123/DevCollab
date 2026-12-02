// Tunables (read lazily so tests / ops can override via environment). Part 1 may fold these into config/env.js.
const int = (name, def) => { const v = Number.parseInt(process.env[name], 10); return Number.isFinite(v) && v > 0 ? v : def; };
module.exports = {
  get batchSize() { return int('OUTBOX_BATCH_SIZE', 50); },
  get pollMs() { return int('OUTBOX_POLL_MS', 1000); },
  get maxAttempts() { return int('OUTBOX_MAX_ATTEMPTS', 10); },
  get leaseMs() { return int('OUTBOX_LEASE_MS', 60_000); },
  get backoffBaseMs() { return int('OUTBOX_BACKOFF_BASE_MS', 2000); },
  get backoffCapMs() { return int('OUTBOX_BACKOFF_CAP_MS', 300_000); },
  get retentionDays() { return int('OUTBOX_RETENTION_DAYS', 7); },
};
