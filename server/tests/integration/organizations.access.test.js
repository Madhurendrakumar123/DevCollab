// HTTP-level access-control tests for organizations, memberships and invitations.
// DB-free like api.test.js: the Prisma singleton is replaced by tests/helpers/fakePrisma.js
// (an in-memory model with real where-filtering, unique constraints and transactions).
process.env.NODE_ENV = 'test';
global.__sendEmail = jest.fn();
jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
jest.mock('../../src/infrastructure/queue/email.queue', () => ({ sendEmail: global.__sendEmail }));
const request = require('supertest');
const jwt = require('jsonwebtoken');
const env = require('../../src/config/env');
const app = require('../../src/app');
const { reset, seed, state } = require('../helpers/fakePrisma');

const tokenFor = (u) => jwt.sign({ email: u.email }, env.JWT_ACCESS_SECRET, { subject: u.id, expiresIn: '5m' });
const as = (u) => ({ Authorization: `Bearer ${tokenFor(u)}` });
let A; let B; let aOwner; let aAdmin; let aMember; let aViewer; let bOwner; let mAOwner; let mAMember; let mAAdmin;

beforeEach(() => {
  reset(); global.__sendEmail.mockReset(); global.__sendEmail.mockResolvedValue(undefined);
  A = seed.org({ name: 'Org A' }); B = seed.org({ name: 'Org B' });
  [aOwner, aAdmin, aMember, aViewer, bOwner] = [0, 1, 2, 3, 4].map(() => seed.user());
  mAOwner = seed.member(A.id, aOwner.id, 'OWNER'); mAAdmin = seed.member(A.id, aAdmin.id, 'ADMIN');
  mAMember = seed.member(A.id, aMember.id, 'MEMBER'); seed.member(A.id, aViewer.id, 'VIEWER');
  seed.member(B.id, bOwner.id, 'OWNER');
});

describe('tenant isolation over HTTP', () => {
  const nested = ['', '/members', '/invitations', '/projects', '/labels', '/issues', '/activity', '/analytics', '/github/status', '/github/repositories'];
  test.each(nested)('non-member gets 404 for GET /organizations/:orgId%s', async (suffix) => {
    const r = await request(app).get(`/api/organizations/${A.id}${suffix}`).set(as(bOwner));
    expect(r.status).toBe(404);
  });
  test('mutations by a non-member are refused with 404 and change nothing', async () => {
    const h = as(bOwner);
    expect((await request(app).patch(`/api/organizations/${A.id}`).set(h).send({ name: 'Pwned' })).status).toBe(404);
    expect((await request(app).delete(`/api/organizations/${A.id}`).set(h)).status).toBe(404);
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAMember.id}`).set(h).send({ role: 'OWNER' })).status).toBe(404);
    expect((await request(app).post(`/api/organizations/${A.id}/invitations`).set(h).send({ email: 'x@x.test' })).status).toBe(404);
    expect(state.rows.organization.find((o) => o.id === A.id).name).toBe('Org A');
    expect(state.rows.membership.find((m) => m.id === mAMember.id).role).toBe('MEMBER');
    expect(state.rows.invitation).toHaveLength(0);
  });
  test('a body/query organizationId cannot redirect a request into another tenant', async () => {
    const r = await request(app).post(`/api/organizations/${B.id}/invitations?organizationId=${A.id}`).set(as(aOwner)).send({ email: 'x@x.test', organizationId: A.id });
    expect(r.status).toBe(404); // aOwner is not a member of B; ids elsewhere are ignored
  });
  test('missing/invalid token -> 401', async () => {
    expect((await request(app).get(`/api/organizations/${A.id}`)).status).toBe(401);
    expect((await request(app).get(`/api/organizations/${A.id}`).set({ Authorization: 'Bearer nope' })).status).toBe(401);
  });
});

describe('role restrictions', () => {
  test('GET org returns caller role and membership id', async () => {
    const r = await request(app).get(`/api/organizations/${A.id}`).set(as(aViewer));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: A.id, role: 'VIEWER' });
    expect(r.body.membershipId).toBeTruthy();
  });
  test('rename: admin yes, member/viewer no; delete: owner only', async () => {
    expect((await request(app).patch(`/api/organizations/${A.id}`).set(as(aAdmin)).send({ name: 'Renamed' })).status).toBe(200);
    expect((await request(app).patch(`/api/organizations/${A.id}`).set(as(aMember)).send({ name: 'Nope' })).status).toBe(403);
    expect((await request(app).delete(`/api/organizations/${A.id}`).set(as(aAdmin))).status).toBe(403);
    expect(state.rows.organization.find((o) => o.id === A.id).name).toBe('Renamed');
  });
  test('admin cannot escalate anyone (or themselves) to OWNER; member cannot change roles', async () => {
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAMember.id}`).set(as(aAdmin)).send({ role: 'OWNER' })).status).toBe(403);
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAAdmin.id}`).set(as(aAdmin)).send({ role: 'OWNER' })).status).toBe(403);
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAMember.id}`).set(as(aMember)).send({ role: 'ADMIN' })).status).toBe(403);
    expect(state.rows.membership.find((m) => m.id === mAMember.id).role).toBe('MEMBER');
  });
  test('invalid role values are rejected by validation', async () => {
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAMember.id}`).set(as(aOwner)).send({ role: 'ROOT' })).status).toBe(400);
  });
  test('sole owner cannot leave or demote themselves', async () => {
    expect((await request(app).delete(`/api/organizations/${A.id}/members/${mAOwner.id}`).set(as(aOwner))).status).toBe(400);
    expect((await request(app).patch(`/api/organizations/${A.id}/members/${mAOwner.id}`).set(as(aOwner)).send({ role: 'ADMIN' })).status).toBe(400);
    expect(state.rows.membership.find((m) => m.id === mAOwner.id).role).toBe('OWNER');
  });
  test('a member can leave; afterwards they get 404 for the org', async () => {
    expect((await request(app).delete(`/api/organizations/${A.id}/members/${mAMember.id}`).set(as(aMember))).status).toBe(204);
    expect((await request(app).get(`/api/organizations/${A.id}`).set(as(aMember))).status).toBe(404);
  });
});

describe('organization creation', () => {
  test('creates an org and makes the caller its OWNER; validates name', async () => {
    const r = await request(app).post('/api/organizations').set(as(aViewer)).send({ name: 'Fresh Org' });
    expect(r.status).toBe(201);
    expect(state.rows.membership.find((m) => m.organizationId === r.body.id && m.userId === aViewer.id).role).toBe('OWNER');
    expect((await request(app).post('/api/organizations').set(as(aViewer)).send({ name: 'x' })).status).toBe(400);
  });
});

describe('invitation lifecycle', () => {
  const token = () => /token=([a-f0-9]+)/.exec(global.__sendEmail.mock.calls.at(-1)[0].text)[1];
  test('invite -> list -> accept by the right account -> replay fails', async () => {
    const invitee = seed.user({ email: 'new@x.test' });
    const inv = await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aAdmin)).send({ email: 'New@X.test', role: 'VIEWER' });
    expect(inv.status).toBe(201);
    expect(inv.body.tokenHash).toBeUndefined();
    expect((await request(app).get(`/api/organizations/${A.id}/invitations`).set(as(aAdmin))).body).toHaveLength(1);
    expect((await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aAdmin)).send({ email: 'new@x.test' })).status).toBe(409);

    const t = token();
    expect((await request(app).post('/api/invitations/accept').set(as(aViewer)).send({ token: t })).status).toBe(403); // wrong account
    const ok = await request(app).post('/api/invitations/accept').set(as(invitee)).send({ token: t });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ organizationId: A.id });
    expect((await request(app).get(`/api/organizations/${A.id}`).set(as(invitee))).body.role).toBe('VIEWER');
    expect((await request(app).post('/api/invitations/accept').set(as(invitee)).send({ token: t })).status).toBe(400);
  });
  test('revoked invitation cannot be accepted; members cannot invite/list/revoke', async () => {
    const invitee = seed.user({ email: 'new@x.test' });
    await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aAdmin)).send({ email: 'new@x.test' });
    const t = token(); const id = state.rows.invitation[0].id;
    expect((await request(app).delete(`/api/organizations/${A.id}/invitations/${id}`).set(as(aMember))).status).toBe(403);
    expect((await request(app).get(`/api/organizations/${A.id}/invitations`).set(as(aMember))).status).toBe(403);
    expect((await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aMember)).send({ email: 'z@x.test' })).status).toBe(403);
    expect((await request(app).delete(`/api/organizations/${A.id}/invitations/${id}`).set(as(aAdmin))).status).toBe(204);
    expect((await request(app).post('/api/invitations/accept').set(as(invitee)).send({ token: t })).status).toBe(400);
  });
  test("another org's admin cannot revoke this org's invitation", async () => {
    await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aAdmin)).send({ email: 'new@x.test' });
    const id = state.rows.invitation[0].id;
    expect((await request(app).delete(`/api/organizations/${A.id}/invitations/${id}`).set(as(bOwner))).status).toBe(404);
    expect((await request(app).delete(`/api/organizations/${B.id}/invitations/${id}`).set(as(bOwner))).status).toBe(404);
    expect(state.rows.invitation[0].status).toBe('PENDING');
  });
  test('validation: bad email, OWNER role, short token', async () => {
    expect((await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aAdmin)).send({ email: 'nope' })).status).toBe(400);
    expect((await request(app).post(`/api/organizations/${A.id}/invitations`).set(as(aOwner)).send({ email: 'a@x.test', role: 'OWNER' })).status).toBe(400);
    expect((await request(app).post('/api/invitations/accept').set(as(aViewer)).send({ token: 'short' })).status).toBe(400);
  });
});
