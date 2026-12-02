// Tenant resolution and issue matching for webhook handlers. Everything takes the transaction client so the
// lookups see the same snapshot as the writes that follow.
const logic = require('../pullRequests/pullRequest.logic');

const INT32_MAX = 2_147_483_647;

// installation id -> organization -> repository. The (GitHub-signed) installation id is the ONLY thing that selects the tenant.
async function resolveRepository(tx, payload) {
  const installationId = payload?.installation?.id;
  const ghRepo = payload?.repository;
  if (!Number.isSafeInteger(installationId) || !ghRepo || !Number.isSafeInteger(ghRepo.id) || typeof ghRepo.full_name !== 'string') return null;
  const inst = await tx.githubInstallation.findUnique({ where: { installationId: BigInt(installationId) } });
  if (!inst) return null;
  const organizationId = inst.organizationId;
  const githubId = BigInt(ghRepo.id);
  let repo = await tx.repository.findUnique({ where: { organizationId_githubId: { organizationId, githubId } } });
  // Repos created after install ("all repositories" access), renamed or transferred are picked up lazily.
  if (!repo || repo.fullName !== ghRepo.full_name || repo.installationId !== BigInt(installationId)) {
    const data = { fullName: ghRepo.full_name, isPrivate: Boolean(ghRepo.private), installationId: BigInt(installationId) };
    repo = await tx.repository.upsert({ where: { organizationId_githubId: { organizationId, githubId } }, update: data, create: { organizationId, githubId, ...data } });
  }
  return { orgId: organizationId, repo };
}

// Resolves "DEV-12" style candidates to issues of ONE organization. A key only counts if a project with that key
// exists in the organization, so "utf-8" never links to anything. Caches per call (a push can carry many commits).
function createIssueResolver(tx, orgId) {
  let projectsByKey = null;
  const issues = new Map();
  const projects = async () => {
    if (!projectsByKey) projectsByKey = new Map((await tx.project.findMany({ where: { organizationId: orgId }, select: { id: true, key: true } })).map((p) => [p.key, p.id]));
    return projectsByKey;
  };
  return {
    async resolve(candidates) {
      for (const c of candidates) {
        if (!Number.isSafeInteger(c.number) || c.number < 1 || c.number > INT32_MAX) continue; // would overflow the Int column and fail forever
        const projectId = (await projects()).get(c.key);
        if (!projectId) continue;
        const cacheKey = `${projectId}:${c.number}`;
        if (!issues.has(cacheKey)) issues.set(cacheKey, await tx.issue.findFirst({ where: { organizationId: orgId, projectId, number: c.number } }));
        if (issues.get(cacheKey)) return issues.get(cacheKey);
      }
      return null;
    },
  };
}

module.exports = { resolveRepository, createIssueResolver, candidateKeys: logic.candidateKeys, extractKeys: logic.extractKeys };
