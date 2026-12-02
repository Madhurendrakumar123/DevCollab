// Seeds a tenant (org + GitHub installation + repo + project DEV with issues) and builds GitHub-shaped payloads.
const db = require('./db');
let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function seedTenant({ org = 'org1', installation = 5001, repoGithubId = 7001, fullName = 'acme/platform', key = 'DEV', issueCount = 4 } = {}) {
  db.$seed('githubInstallation', { organizationId: org, installationId: BigInt(installation), accountLogin: 'acme', accountType: 'Organization' });
  const repo = db.$seed('repository', { organizationId: org, githubId: BigInt(repoGithubId), fullName, installationId: BigInt(installation) });
  const project = db.$seed('project', { id: `${org}-${key}`, organizationId: org, key, name: key });
  const issues = [];
  for (let i = 1; i <= issueCount; i += 1) issues.push(db.$seed('issue', { id: `${org}-${key}-${i}`, organizationId: org, projectId: project.id, number: i, title: `Issue ${i}`, reporterId: 'reporter1', assigneeId: 'assignee1', position: i }));
  return { org, repo, project, issues, installation, repoGithubId, fullName };
}

const t = (s) => new Date(Date.UTC(2026, 10, 30, 12, 0, s)).toISOString();
const base = (tenant) => ({ installation: { id: tenant.installation }, repository: { id: tenant.repoGithubId, full_name: tenant.fullName, private: false } });
const prPayload = (tenant, action, { number = 7, title = 'Some change', body = '', branch = 'dev-1-feature', draft = false, state = 'open', merged = false, at = 10, user = 'octo' } = {}) => ({
  ...base(tenant), action, number,
  pull_request: { number, title, body, state, draft, merged, merged_at: merged ? t(at) : null, updated_at: t(at), html_url: `https://github.com/${tenant.fullName}/pull/${number}`, head: { ref: branch }, user: { login: user } },
});
const sha = (i) => String(i).padStart(40, 'a').slice(-40);
const pushPayload = (tenant, { branch = 'dev-1-feature', created = false, deleted = false, commits = [], ref } = {}) => ({
  ...base(tenant), ref: ref ?? `refs/heads/${branch}`, created, deleted,
  commits: commits.map((c, i) => ({ id: sha(c.i ?? i + 1), message: c.message ?? 'work', timestamp: t(5), url: `https://github.com/${tenant.fullName}/commit/${sha(c.i ?? i + 1)}`, author: { name: 'Octo', username: 'octo' } })),
});

// Persist a delivery exactly like the HTTP layer would, ready for processDelivery().
async function persist(event, payload, deliveryId = uid()) {
  const store = require('../../src/modules/github/webhook.repository');
  await store.receive({ deliveryId, event, action: payload.action ?? null, installationId: null, payload, payloadHash: 'h' });
  return deliveryId;
}
const issue = (id) => db.$table('issue').find((i) => i.id === id);
const activities = (action) => db.$table('activity').filter((a) => !action || a.action === action);
const outbox = (type) => db.$table('outboxEvent').filter((e) => !type || e.type === type);
module.exports = { db, uid, seedTenant, prPayload, pushPayload, persist, issue, activities, outbox, t, sha };
