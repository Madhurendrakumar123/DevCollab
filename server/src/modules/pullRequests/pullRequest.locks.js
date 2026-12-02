// Transaction-scoped advisory lock (released automatically at COMMIT/ROLLBACK). It serialises webhook handlers that
// touch the same pull request / issue / repository push stream, so out-of-order or concurrent deliveries cannot
// interleave their read-modify-write cycles. It is a database-internal lock, not an external side effect.
async function advisoryLock(tx, key) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
module.exports = { advisoryLock };
