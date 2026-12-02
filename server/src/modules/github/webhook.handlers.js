// event -> handler. `transactional: true` handlers receive a Prisma transaction client; the processor commits their
// writes together with the "delivery processed" mark. Installation handlers live in githubSync.service (not part 8),
// use the global client and are idempotent, so they run outside the transaction.
const pullRequests = require('../pullRequests/pullRequest.service');
const sync = require('./githubSync.service');

module.exports = {
  pull_request: { transactional: true, handle: ({ tx, payload, delivery }) => pullRequests.handlePullRequest(tx, payload, { deliveryId: delivery.deliveryId }) },
  push: { transactional: true, handle: ({ tx, payload, delivery }) => pullRequests.handlePush(tx, payload, { deliveryId: delivery.deliveryId }) },
  installation: { transactional: false, handle: ({ payload }) => sync.handleInstallationEvent(payload) },
  installation_repositories: { transactional: false, handle: ({ payload }) => sync.handleInstallationRepositories(payload) },
};
