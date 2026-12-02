// Tunables, read lazily. Part 1 may fold these into config/env.js.
const int = (name, def) => { const v = Number.parseInt(process.env[name], 10); return Number.isFinite(v) && v > 0 ? v : def; };
module.exports = {
  get maxAttempts() { return int('WEBHOOK_MAX_ATTEMPTS', 8); },
  get backoffBaseMs() { return int('WEBHOOK_BACKOFF_BASE_MS', 5000); },
  get backoffCapMs() { return int('WEBHOOK_BACKOFF_CAP_MS', 900_000); },
  get leaseMs() { return int('WEBHOOK_LEASE_MS', 300_000); },        // a claim older than this is considered crashed
  get sweepMs() { return int('WEBHOOK_SWEEP_MS', 15_000); },
  get sweepGraceMs() { return int('WEBHOOK_SWEEP_GRACE_MS', 30_000); }, // give the queue a head start before the sweeper steps in
  get concurrency() { return int('WEBHOOK_CONCURRENCY', 1); },
  get txTimeoutMs() { return int('WEBHOOK_TX_TIMEOUT_MS', 20_000); },
  get retentionDays() { return int('WEBHOOK_RETENTION_DAYS', 30); },
};
