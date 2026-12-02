// Two organizations, one user in each. Walks every request path owned by this part and shows that
// identifiers from one tenant never reach the other tenant's data.
jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
jest.mock('../../src/config/env', () => ({ CLIENT_URL: 'http://localhost:5173' }));
jest.mock('../../src/infrastructure/queue/email.queue', () => ({ sendEmail: async () => {} }));
const { reset, seed, state } = require('../helpers/fakePrisma');
const authorizeOrg = require('../../src/middleware/authorizeOrganization');
const memberships = require('../../src/modules/memberships/membership.service');
const invitations = require('../../src/modules/invitations/invitation.service');

const gate = async (userId, orgId, role = 'VIEWER') => { let e; await authorizeOrg(role)({ user: { id: userId }, params: { orgId } }, {}, (x) => { e = x; }); return e; };
let A; let B; let aOwner; let bOwner; let mA; let mB; let invA; let invB;
beforeEach(() => {
  reset();
  A = seed.org({ name: 'A' }); B = seed.org({ name: 'B' });
  aOwner = seed.user(); bOwner = seed.user();
  mA = seed.member(A.id, aOwner.id, 'OWNER'); mB = seed.member(B.id, bOwner.id, 'OWNER');
  invA = seed.invitation({ organizationId: A.id, email: 'a@x.test', tokenHash: 'ha' });
  invB = seed.invitation({ organizationId: B.id, email: 'b@x.test', tokenHash: 'hb' });
});

test('membership: each owner is a member of their own org only', async () => {
  expect(await gate(aOwner.id, A.id, 'OWNER')).toBeUndefined();
  expect((await gate(aOwner.id, B.id)).status).toBe(404);
  expect((await gate(bOwner.id, A.id)).status).toBe(404);
});
test('owner of A cannot read, change or remove anything in B through A-scoped services', async () => {
  expect((await memberships.list(A.id)).map((m) => m.id)).toEqual([mA.id]);
  await expect(memberships.changeRole({ userId: aOwner.id }, A.id, mB.id, 'VIEWER')).rejects.toMatchObject({ status: 404 });
  await expect(memberships.remove({ userId: aOwner.id }, A.id, mB.id)).rejects.toMatchObject({ status: 404 });
  expect((await invitations.list(A.id)).map((i) => i.id)).toEqual([invA.id]);
  await expect(invitations.revoke({ userId: aOwner.id }, A.id, invB.id)).rejects.toMatchObject({ status: 404 });
  expect(state.rows.membership.find((m) => m.id === mB.id).role).toBe('OWNER');
  expect(state.rows.invitation.find((i) => i.id === invB.id).status).toBe('PENDING');
});
test('owner of A cannot act on B by calling B-scoped services (not a member of B)', async () => {
  await expect(memberships.changeRole({ userId: aOwner.id }, B.id, mB.id, 'VIEWER')).rejects.toMatchObject({ status: 404 });
  await expect(memberships.remove({ userId: aOwner.id }, B.id, mB.id)).rejects.toMatchObject({ status: 404 });
  await expect(invitations.revoke({ userId: aOwner.id }, B.id, invB.id)).rejects.toMatchObject({ status: 404 });
  await expect(invitations.invite({ userId: aOwner.id }, B, { email: 'evil@x.test', role: 'ADMIN' })).rejects.toMatchObject({ status: 404 });
  expect(state.rows.invitation.filter((i) => i.organizationId === B.id)).toHaveLength(1);
});
test('an owner of A cannot invite someone into B by passing B as the org object either', async () => {
  // org objects only come from authorizeOrganization (membership-verified); the service still re-checks the actor
  await expect(invitations.invite({ userId: aOwner.id }, B, { email: 'evil@x.test', role: 'MEMBER' })).rejects.toMatchObject({ status: 404 });
});
test("B's invitation token cannot be used to join A, and joining B does not touch A", async () => {
  const joiner = seed.user({ email: 'b@x.test' });
  const t = 'b'.repeat(40);
  state.rows.invitation.find((i) => i.id === invB.id).tokenHash = require('../../src/shared/utils/tokens').hashToken(t);
  expect(await invitations.accept({ id: joiner.id }, t)).toEqual({ organizationId: B.id });
  expect(state.rows.membership.filter((m) => m.userId === joiner.id).map((m) => m.organizationId)).toEqual([B.id]);
  expect((await gate(joiner.id, A.id)).status).toBe(404);
});
test('being OWNER in A grants no rights in B even when roles are equal', async () => {
  // a user who is OWNER in A and VIEWER in B is only a viewer in B
  seed.member(B.id, aOwner.id, 'VIEWER');
  expect((await gate(aOwner.id, B.id, 'ADMIN')).status).toBe(403);
  await expect(memberships.changeRole({ userId: aOwner.id }, B.id, mB.id, 'VIEWER')).rejects.toMatchObject({ status: 403 });
});
