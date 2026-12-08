const { z } = require('zod');
const repo = require('./github.repository');
const app = require('./githubApp.service');
const sync = require('./githubSync.service');
const gh = require('../../infrastructure/github/githubClient');
const pullRequests = require('../pullRequests/pullRequest.service');
const activity = require('../activity/activity.service');
const AppError = require('../../shared/errors/AppError');
const { atLeast } = require('../../shared/constants/roles');
const env = require('../../config/env');
const logger = require('../../config/logger');

// A 404 on the installation itself (authenticated as the app) means it really is gone, not that a token expired.
async function isGoneOnGithub(inst) {
  try { await gh.getInstallation(inst.installationId); return false; } catch (e) { return e.code === 'GITHUB_NOT_FOUND'; }
}

const callbackQuery = z.object({
  installation_id: z.string().regex(/^\d{1,19}$/).optional(),
  setup_action: z.string().max(32).optional(),
  code: z.string().max(256).optional(),
});

const clientBase = () => env.CLIENT_URL.split(',')[0].trim().replace(/\/$/, '');

module.exports = {
  async status(orgId) {
    const installations = await repo.listInstallations(orgId);
    return {
      configured: app.isConfigured(), implemented: true, oauthConfigured: gh.isOAuthConfigured(),
      installations: installations.map((i) => ({ id: i.id, githubInstallationId: String(i.installationId), accountLogin: i.accountLogin, accountType: i.accountType, createdAt: i.createdAt })),
    };
  },

  install: (orgId, userId) => ({ url: app.installUrl({ orgId, userId }) }),

  listRepositories: (orgId) => repo.listRepos(orgId),

  // One installation failing (suspended, uninstalled, rate limited) must not block the others.
  async syncAll(orgId) {
    const installations = await repo.listInstallations(orgId);
    if (!installations.length) throw AppError.badRequest('No GitHub installation is connected');
    const results = [];
    let firstError = null;
    for (const inst of installations) {
      const base = { id: inst.id, githubInstallationId: String(inst.installationId), accountLogin: inst.accountLogin };
      try {
        results.push({ ...base, status: 'ok', ...(await sync.syncInstallation(orgId, inst.installationId)) });
      } catch (e) {
        if (e.code === 'GITHUB_INSTALLATION_SUSPENDED') { results.push({ ...base, status: 'suspended' }); continue; }
        if (e.code === 'GITHUB_NOT_FOUND' && (await isGoneOnGithub(inst))) { // uninstalled while our webhook was missed
          await sync.removeInstallation(inst);
          results.push({ ...base, status: 'removed' });
          continue;
        }
        logger.warn({ err: e.message, code: e.code, organizationId: orgId }, 'github sync failed');
        firstError = firstError || e;
        results.push({ ...base, status: 'error', code: e.code || 'ERROR' });
      }
    }
    if (firstError && results.every((r) => r.status === 'error')) throw firstError; // nothing worked: surface the real failure
    const ok = results.filter((r) => r.status === 'ok');
    return { synced: ok.reduce((n, r) => n + r.synced, 0), removed: ok.reduce((n, r) => n + r.removed, 0), installations: results };
  },

  async updateRepository(orgId, repoId, { projectId }, actorId) {
    const existing = await repo.findRepo(orgId, repoId);
    if (!existing) throw AppError.notFound('Repository not found');
    if (projectId && !(await repo.findProject(orgId, projectId))) throw AppError.badRequest('Project not in this organization'); // cross-tenant guard
    const updated = await repo.updateRepo(repoId, { projectId });
    if ((existing.projectId || null) !== (projectId || null)) {
      await activity.record({ organizationId: orgId, actorId, entityType: 'REPOSITORY', entityId: repoId, action: projectId ? 'GITHUB_REPOSITORY_LINKED' : 'GITHUB_REPOSITORY_UNLINKED', metadata: { repository: existing.fullName, projectId: projectId || existing.projectId } });
    }
    return updated;
  },

  async listPullRequests(orgId, { state, skip, take, page }) {
    const [items, total] = await pullRequests.listForOrg(orgId, { state, skip, take });
    return { items, total, page, limit: take };
  },

  async disconnect(orgId, id, actorId) {
    const inst = await repo.findInstallationInOrg(orgId, id);
    if (!inst) throw AppError.notFound('Installation not found');
    // Best effort: also uninstall on GitHub's side so no webhooks keep flowing for a disconnected org.
    if (gh.isConfigured()) { try { await gh.deleteInstallation(inst.installationId); } catch (e) { logger.warn({ err: e.message }, 'could not uninstall on GitHub'); } }
    await sync.removeInstallation(inst); // repositories + their pull requests are removed in one transaction
    await activity.record({ organizationId: orgId, actorId, entityType: 'ORGANIZATION', entityId: orgId, action: 'GITHUB_DISCONNECTED', metadata: { account: inst.accountLogin } });
  },

  // Browser redirect from GitHub after install: no Authorization header, so trust ONLY the signed state.
  // Always answers with a client URL (never JSON) so the user lands back in the app.
  async handleCallback(query = {}) {
    let st;
    try {
      if (typeof query.state !== 'string' || query.state.length > 2048) throw new Error('bad state');
      st = app.verifyState(query.state);
    } catch { return `${clientBase()}/?github=invalid_state`; }
    const back = (result) => `${clientBase()}/o/${encodeURIComponent(st.orgId)}/github?github=${result}`;

    // Single use: a replayed redirect (browser history, shared link, log scraping) is rejected.
    try { if (!(await app.consumeState(st))) return `${clientBase()}/?github=invalid_state`; } catch (e) {
      logger.warn({ err: e.message }, 'github install state could not be consumed');
      return back('error');
    }

    const parsed = callbackQuery.safeParse(query);
    const membership = await repo.membership(st.userId, st.orgId);
    if (!membership || !atLeast(membership.role, 'ADMIN')) return back('forbidden'); // demoted or removed since they started
    if (!parsed.success) return back('invalid');
    const { installation_id: rawId, setup_action: setupAction, code } = parsed.data;
    if (setupAction === 'request' || !rawId) return back('pending'); // an org owner still has to approve the install
    const installationId = BigInt(rawId);

    let info;
    try {
      await app.assertUserOwnsInstallation(code, rawId);
      const existing = await repo.findInstallationByGithubId(installationId);
      if (existing && existing.organizationId !== st.orgId) return back('already_connected'); // one installation = one organization
      info = await gh.getInstallation(rawId);
      if (app.isSuspended(info)) return back('suspended');
      const row = await repo.upsertInstallation({ organizationId: st.orgId, installationId, accountLogin: info.account.login, accountType: info.account.type, installedById: st.userId });
      // Race: another organization completed its callback for the SAME installation between the lookup above and this
      // upsert. The upsert then only touched the existing row (it never changes organizationId), so do not report
      // success or import that installation's repositories into this organization.
      if (row?.organizationId && row.organizationId !== st.orgId) return back('already_connected');
    } catch (e) {
      logger.warn({ err: e.message, status: e.status, code: e.code }, 'github callback failed');
      return back(e.status === 403 ? 'unverified' : 'error');
    }

    await activity.record({ organizationId: st.orgId, actorId: st.userId, entityType: 'ORGANIZATION', entityId: st.orgId, action: 'GITHUB_CONNECTED', metadata: { account: info.account.login } });
    // The installation is connected at this point; a GitHub hiccup while importing repositories must not make the
    // whole connect look failed. The user can retry with "Sync".
    try { await sync.syncInstallation(st.orgId, installationId); } catch (e) { logger.warn({ err: e.message, code: e.code }, 'initial github sync failed after connect'); }
    return back('connected');
  },
};
