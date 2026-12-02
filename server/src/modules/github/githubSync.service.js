const prisma = require('../../infrastructure/database/prisma');
const gh = require('../../infrastructure/github/githubClient');
const repo = require('./github.repository');
const logger = require('../../config/logger');

const UPSERT_CHUNK = 100;

const repoData = (installationId, r) => ({ fullName: r.full_name, isPrivate: Boolean(r.private), installationId: BigInt(installationId) });

function upsertOp(organizationId, installationId, r) {
  const data = repoData(installationId, r);
  return prisma.repository.upsert({
    where: { organizationId_githubId: { organizationId, githubId: BigInt(r.id) } },
    update: data, // never touches projectId: a manual project association survives every re-sync
    create: { organizationId, githubId: BigInt(r.id), ...data },
  });
}
const upsertRepo = (organizationId, installationId, r) => upsertOp(organizationId, installationId, r);

// Concurrent syncs of the same installation (double click, callback + manual button, unsuspend webhook) share one run.
const inFlight = new Map();

async function runSync(organizationId, installationId) {
  const { repositories, complete } = await gh.listInstallationRepos(installationId);
  for (let i = 0; i < repositories.length; i += UPSERT_CHUNK) {
    await prisma.$transaction(repositories.slice(i, i + UPSERT_CHUNK).map((r) => upsertOp(organizationId, installationId, r)));
  }
  let removed = 0;
  if (complete) {
    // Only trust the listing as "everything the installation can see" when it is provably complete.
    const res = await prisma.repository.deleteMany({
      where: { organizationId, installationId: BigInt(installationId), githubId: { notIn: repositories.map((r) => BigInt(r.id)) } },
    });
    removed = res.count;
  } else {
    logger.warn({ organizationId, installationId: String(installationId), fetched: repositories.length }, 'github repo listing incomplete: skipped removal of stale repositories');
  }
  return { synced: repositories.length, removed, complete };
}

// Mirror the repositories the installation can see; drop ones that are no longer accessible. Idempotent: running it
// twice in a row changes nothing the second time.
function syncInstallation(organizationId, installationId) {
  const key = `${organizationId}:${installationId}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const p = runSync(organizationId, installationId).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

// Removes an installation and its repositories (and, by cascade, their pull requests).
async function removeInstallation(inst) {
  await repo.deleteInstallationAndRepos(inst.organizationId, inst);
  gh.evictInstallationToken(inst.installationId);
  logger.info({ organizationId: inst.organizationId }, 'github installation removed');
}

// --- webhook handlers (installation lifecycle) ---
async function handleInstallationEvent(payload) {
  const inst = await prisma.githubInstallation.findUnique({ where: { installationId: BigInt(payload.installation.id) } });
  if (!inst) return { ignored: 'unknown installation' };
  switch (payload.action) {
    case 'deleted':
      await removeInstallation(inst);
      return { removed: true };
    case 'suspend':
      // GitHub revokes the installation's tokens while it is suspended. Keep the data (the schema has no suspended
      // flag), just drop the cached token so we never use a dead one.
      gh.evictInstallationToken(inst.installationId);
      logger.info({ organizationId: inst.organizationId }, 'github installation suspended');
      return { suspended: true };
    case 'unsuspend': {
      // Repositories may have changed while it was suspended.
      const result = await syncInstallation(inst.organizationId, inst.installationId);
      return { unsuspended: true, ...result };
    }
    default:
      return { ignored: true };
  }
}

async function handleInstallationRepositories(payload) {
  const inst = await prisma.githubInstallation.findUnique({ where: { installationId: BigInt(payload.installation.id) } });
  if (!inst) return { ignored: 'unknown installation' };
  const added = payload.repositories_added || [];
  for (const r of added) await upsertRepo(inst.organizationId, inst.installationId, r);
  const removedIds = (payload.repositories_removed || []).map((r) => BigInt(r.id));
  if (removedIds.length) {
    // Scoped to this installation: another installation's repositories are never touched.
    await prisma.repository.deleteMany({ where: { organizationId: inst.organizationId, installationId: inst.installationId, githubId: { in: removedIds } } });
  }
  return { added: added.length, removed: removedIds.length };
}

module.exports = { upsertRepo, syncInstallation, removeInstallation, handleInstallationEvent, handleInstallationRepositories };
