// REAL Postgres (+ schema from docs/part8-webhooks-realtime.md applied). Skipped unless PART8_DB_TESTS=1.
//   PART8_DB_TESTS=1 DATABASE_URL=postgresql://... npx jest tests/integration/webhook.pipeline.test.js
// Verifies what the in-memory fake in tests/unit cannot: the advisory locks and compare-and-set claims under true concurrency.
process.env.NODE_ENV = 'test';
// describe.skip would still run the body (and so require a generated Prisma client), so register one skipped test instead.
const suite = process.env.PART8_DB_TESTS === '1' ? describe : (name) => test.skip(`${name} (set PART8_DB_TESTS=1 to run)`, () => {});

suite('webhook pipeline on real Postgres', () => {
  const prisma = require('../../src/infrastructure/database/prisma');
  const store = require('../../src/modules/github/webhook.repository');
  const { processDelivery } = require('../../src/modules/github/webhook.processor');
  const dispatcher = require('../../src/infrastructure/outbox/outbox.dispatcher');
  const sfx = Date.now().toString(36);
  let org; let repo; let issue; const installation = BigInt(Math.floor(Math.random() * 1e9) + 1e9);

  beforeAll(async () => {
    const user = await prisma.user.create({ data: { email: `p8-${sfx}@x.dev`, name: 'p8', passwordHash: 'x' } });
    org = await prisma.organization.create({ data: { name: 'p8', slug: `p8-${sfx}` } });
    const project = await prisma.project.create({ data: { organizationId: org.id, name: 'P8', key: 'PEIGHT', issueCounter: 1 } });
    issue = await prisma.issue.create({ data: { organizationId: org.id, projectId: project.id, number: 1, title: 't', reporterId: user.id } });
    await prisma.githubInstallation.create({ data: { organizationId: org.id, installationId: installation, accountLogin: 'p8', accountType: 'User' } });
    repo = await prisma.repository.create({ data: { organizationId: org.id, githubId: BigInt(Date.now()), fullName: `p8/${sfx}`, installationId: installation } });
  });
  afterAll(async () => { await prisma.organization.delete({ where: { id: org.id } }); await prisma.$disconnect(); });

  const payload = (action, at, extra = {}) => ({ action, installation: { id: Number(installation) }, repository: { id: Number(repo.githubId), full_name: repo.fullName },
    pull_request: { number: 1, title: 'PEIGHT-1 x', body: '', state: 'open', draft: false, merged: false, merged_at: null, updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, at)).toISOString(), html_url: 'https://github.com/x/y/pull/1', head: { ref: 'peight-1-x' }, user: { login: 'u' }, ...extra } });
  const deliver = async (id, event, p) => { await store.receive({ deliveryId: id, event, installationId: installation, payload: p, payloadHash: 'h' }); };

  test('N workers racing on one delivery: exactly one runs it', async () => {
    const id = `p8-a-${sfx}`; await deliver(id, 'pull_request', payload('opened', 10));
    const r = await Promise.all(Array.from({ length: 6 }, () => processDelivery(id)));
    expect(r.filter((x) => x.status !== 'SKIPPED')).toHaveLength(1);
    expect((await prisma.webhookDelivery.findUnique({ where: { deliveryId: id } })).attempts).toBe(1);
    expect(await prisma.activity.count({ where: { organizationId: org.id, action: 'PR_LINKED' } })).toBe(1);
  });

  test('concurrent opened/closed(merged) deliveries for the same PR converge to MERGED / Done', async () => {
    const merged = { state: 'closed', merged: true, merged_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 30)).toISOString() };
    const a = `p8-b-${sfx}`; const b = `p8-c-${sfx}`;
    await deliver(a, 'pull_request', payload('reopened', 20)); await deliver(b, 'pull_request', payload('closed', 30, merged));
    await Promise.all([processDelivery(a), processDelivery(b)]);
    const pr = await prisma.pullRequest.findFirst({ where: { repositoryId: repo.id, number: 1 } });
    expect(pr.state).toBe('MERGED');
    expect((await prisma.issue.findUnique({ where: { id: issue.id } })).status).toBe('DONE');
    expect(await prisma.notification.count({ where: { type: 'PR_MERGED', payload: { path: ['issueId'], equals: issue.id } } })).toBeLessThanOrEqual(2);
  });

  test('concurrent outbox dispatchers publish each event once', async () => {
    const seen = [];
    for (let i = 0; i < 20; i += 1) await prisma.outboxEvent.create({ data: { type: 'test.p8', payload: { i, sfx } } });
    const handlers = { 'test.p8': async (p) => { if (p.sfx === sfx) seen.push(p.i); } };
    await Promise.all([1, 2, 3, 4].map(() => dispatcher.dispatchBatch({ handlers })));
    expect(seen.sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });
});
