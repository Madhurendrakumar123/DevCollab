jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
const { reset, seed, state } = require('../helpers/fakePrisma');
const service = require('../../src/modules/organizations/organization.service');
const controller = require('../../src/modules/organizations/organization.controller');

const call = async (handler, req) => {
  const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } };
  let err; await handler(req, res, (e) => { err = e; });
  return { res, err };
};
let user;
beforeEach(() => { reset(); user = seed.user(); });

describe('create', () => {
  test('creator becomes OWNER atomically; slug derived from name', async () => {
    const org = await service.create(user.id, 'Acme Engineering');
    expect(org.slug).toBe('acme-engineering');
    const ms = state.rows.membership.filter((m) => m.organizationId === org.id);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ userId: user.id, role: 'OWNER' });
  });
  test('duplicate names get distinct slugs', async () => {
    const a = await service.create(user.id, 'Acme'); const b = await service.create(user.id, 'Acme');
    expect(a.slug).toBe('acme');
    expect(b.slug === a.slug).toBe(false);
  });
  test('slug race: unique-index collision is retried instead of surfacing a 409', async () => {
    seed.org({ slug: 'acme' });
    // slugExists says "free" the first time (simulated race), but the insert collides
    const repo = require('../../src/modules/organizations/organization.repository');
    const real = repo.slugExists; repo.slugExists = async () => false;
    try { expect((await service.create(user.id, 'Acme')).slug.startsWith('acme-')).toBe(true); } finally { repo.slugExists = real; }
  });
  test('creating an org never grants access to another org', async () => {
    const other = seed.org(); seed.member(other.id, seed.user().id, 'OWNER');
    const org = await service.create(user.id, 'Mine');
    expect(state.rows.membership.filter((m) => m.userId === user.id).map((m) => m.organizationId)).toEqual([org.id]);
  });
});

describe('update / remove', () => {
  test('update only touches the name, even if the body carries other fields', async () => {
    const org = seed.org({ name: 'Old', slug: 'old' });
    await service.update(org.id, { name: 'New', slug: 'hijacked', id: 'zzz' });
    const row = state.rows.organization.find((o) => o.id === org.id);
    expect(row.name).toBe('New'); expect(row.slug).toBe('old'); expect(row.id).toBe(org.id);
  });
  test('remove deletes the org and cascades only its own data', async () => {
    const a = seed.org(); const b = seed.org(); const u = seed.user();
    seed.member(a.id, u.id, 'OWNER'); seed.member(b.id, u.id, 'OWNER');
    await service.remove(a.id);
    expect(state.rows.organization.map((o) => o.id)).toEqual([b.id]);
    expect(state.rows.membership.every((m) => m.organizationId === b.id)).toBe(true);
  });
});

describe('controller', () => {
  test('schema trims and validates names', () => {
    expect(controller.schema.safeParse({ name: '  Acme  ' }).data).toEqual({ name: 'Acme' });
    expect(controller.schema.safeParse({ name: ' a ' }).success).toBe(false);
    expect(controller.schema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
    expect(controller.schema.safeParse({}).success).toBe(false);
    expect(controller.schema.safeParse({ name: 'ok', role: 'OWNER' }).data).toEqual({ name: 'ok' }); // unknown keys stripped
  });
  test('get returns the org with the CALLER role and membership id', async () => {
    const org = seed.org(); const m = seed.member(org.id, user.id, 'VIEWER');
    const { res } = await call(controller.get, { org, membership: m });
    expect(res.body).toMatchObject({ id: org.id, role: 'VIEWER', membershipId: m.id });
  });
  test('update by a non-admin is refused even if routing were misconfigured', async () => {
    const org = seed.org(); const m = seed.member(org.id, user.id, 'MEMBER');
    const { err } = await call(controller.update, { org, membership: m, body: { name: 'Pwned' } });
    expect(err.status).toBe(403);
    expect(state.rows.organization.find((o) => o.id === org.id).name === 'Pwned').toBe(false);
  });
  test('delete: owner only (admin refused), owner gets 204', async () => {
    const org = seed.org(); const admin = seed.member(org.id, user.id, 'ADMIN');
    expect((await call(controller.remove, { org, membership: admin })).err.status).toBe(403);
    expect(state.rows.organization).toHaveLength(1);
    const { res } = await call(controller.remove, { org, membership: { ...admin, role: 'OWNER' } });
    expect(res.statusCode).toBe(204);
    expect(state.rows.organization).toHaveLength(0);
  });
});
