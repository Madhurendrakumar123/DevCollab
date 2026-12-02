#!/usr/bin/env node
// Simulates GitHub for local testing: creates a fake installation + repository for the seeded "acme" org and
// sends properly SIGNED webhooks to your running API, exactly like GitHub would. No GitHub App needed.
//
//   node scripts/github-demo.js setup    connect a fake "acme-demo/platform" repo to the Platform project
//   node scripts/github-demo.js branch   push of feat/dev-4-github-webhook-handler   -> DEV-4: Todo -> In Progress
//   node scripts/github-demo.js open     PR #7 "DEV-4: ..." opened                   -> DEV-4: In Review
//   node scripts/github-demo.js merge    PR #7 merged                                -> DEV-4: Done
//   node scripts/github-demo.js all      setup + branch + open + merge, 3 seconds apart (watch the board!)
//   node scripts/github-demo.js reset    remove the demo PR and put DEV-4 back to Todo
//
// Needs GITHUB_WEBHOOK_SECRET in server/.env (any string, e.g. GITHUB_WEBHOOK_SECRET=dev-secret) and the API running.
require('dotenv').config();
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const API = process.env.DEMO_API_URL || `http://localhost:${process.env.PORT || 4000}`;
const SECRET = process.env.GITHUB_WEBHOOK_SECRET;
const INSTALLATION_ID = 9990001n;
const REPO = { id: 9990002, full_name: 'acme-demo/platform', private: false };
const BRANCH = 'feat/dev-4-github-webhook-handler';
const PR_NUMBER = 7;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(event, payload) {
  const body = JSON.stringify(payload);
  const signature = 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');
  const res = await fetch(`${API}/api/github/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-GitHub-Delivery': crypto.randomUUID(), 'X-Hub-Signature-256': signature },
    body,
  });
  console.log(`  -> ${event}${payload.action ? ':' + payload.action : ''}  ${res.status}  ${await res.text()}`);
  if (!res.ok) process.exitCode = 1;
}

const base = { repository: REPO, installation: { id: Number(INSTALLATION_ID) } };
const pr = (action, extra = {}) => ({
  ...base, action, number: PR_NUMBER,
  pull_request: {
    number: PR_NUMBER, title: 'DEV-4: Handle GitHub webhooks', body: 'Processes pull_request and push events.', state: 'open', draft: false,
    merged: false, merged_at: null, html_url: `https://github.com/${REPO.full_name}/pull/${PR_NUMBER}`, head: { ref: BRANCH }, user: { login: 'dev-member' }, ...extra,
  },
});

const steps = {
  async setup() {
    const org = await prisma.organization.findUnique({ where: { slug: 'acme' } });
    if (!org) throw new Error('Seeded organization "acme" not found. Run: npm run db:seed');
    const project = await prisma.project.findFirst({ where: { organizationId: org.id, key: 'DEV' } });
    await prisma.githubInstallation.upsert({
      where: { installationId: INSTALLATION_ID }, update: {},
      create: { organizationId: org.id, installationId: INSTALLATION_ID, accountLogin: 'acme-demo', accountType: 'Organization' },
    });
    await prisma.repository.upsert({
      where: { organizationId_githubId: { organizationId: org.id, githubId: BigInt(REPO.id) } }, update: {},
      create: { organizationId: org.id, githubId: BigInt(REPO.id), fullName: REPO.full_name, installationId: INSTALLATION_ID, projectId: project?.id },
    });
    console.log('  demo installation + repository ready (acme-demo/platform)');
  },
  branch: () => send('push', { ...base, ref: `refs/heads/${BRANCH}`, created: true, deleted: false }),
  open: () => send('pull_request', pr('opened')),
  merge: () => send('pull_request', pr('closed', { state: 'closed', merged: true, merged_at: new Date().toISOString() })),
  async reset() {
    const org = await prisma.organization.findUnique({ where: { slug: 'acme' } });
    const repo = await prisma.repository.findFirst({ where: { organizationId: org.id, githubId: BigInt(REPO.id) } });
    if (repo) await prisma.pullRequest.deleteMany({ where: { repositoryId: repo.id } });
    const project = await prisma.project.findFirst({ where: { organizationId: org.id, key: 'DEV' } });
    await prisma.issue.updateMany({ where: { projectId: project.id, number: 4 }, data: { status: 'TODO', branchName: null, completedAt: null } });
    console.log('  DEV-4 is back to Todo and the demo PR is removed');
  },
};

(async () => {
  const cmd = process.argv[2];
  if (!steps[cmd] && cmd !== 'all') { console.log(require('fs').readFileSync(__filename, 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, '')); return; }
  if (cmd !== 'setup' && cmd !== 'reset' && !SECRET) { console.error('Set GITHUB_WEBHOOK_SECRET in server/.env (any value), restart the server, then retry.'); process.exitCode = 1; return; }
  if (cmd === 'all') {
    for (const name of ['setup', 'branch', 'open', 'merge']) { console.log(`\n[${name}]`); await steps[name](); if (name !== 'merge') await sleep(3000); }
  } else { await steps[cmd](); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
