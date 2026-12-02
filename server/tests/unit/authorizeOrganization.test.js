jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
const { reset, seed } = require('../helpers/fakePrisma');
const authorizeOrg = require('../../src/middleware/authorizeOrganization');

const run = async (mw, req) => { let err; await mw(req, {}, (e) => { err = e; }); return err; };
let orgA; let orgB; let owner; let viewer; let outsider;
beforeEach(() => {
  reset();
  orgA = seed.org(); orgB = seed.org();
  owner = seed.user(); viewer = seed.user(); outsider = seed.user();
  seed.member(orgA.id, owner.id, 'OWNER'); seed.member(orgA.id, viewer.id, 'VIEWER');
  seed.member(orgB.id, outsider.id, 'OWNER'); // outsider belongs to B only
});

test('member passes and req.org / req.membership are set from the database', async () => {
  const req = { user: { id: viewer.id }, params: { orgId: orgA.id } };
  expect(await run(authorizeOrg('VIEWER'), req)).toBeUndefined();
  expect(req.org.id).toBe(orgA.id);
  expect(req.membership.role).toBe('VIEWER');
});
test('non-member gets 404 (not 403), so org existence cannot be probed', async () => {
  const e = await run(authorizeOrg('VIEWER'), { user: { id: outsider.id }, params: { orgId: orgA.id } });
  expect(e.status).toBe(404);
});
test('nonexistent org looks identical to an org the caller is not in', async () => {
  const e1 = await run(authorizeOrg('VIEWER'), { user: { id: outsider.id }, params: { orgId: orgA.id } });
  const e2 = await run(authorizeOrg('VIEWER'), { user: { id: outsider.id }, params: { orgId: 'does-not-exist' } });
  expect(e1.status).toBe(e2.status);
  expect(e1.message).toBe(e2.message);
});
test('insufficient role is 403', async () => {
  const e = await run(authorizeOrg('ADMIN'), { user: { id: viewer.id }, params: { orgId: orgA.id } });
  expect(e.status).toBe(403);
});
test('organizationId in body/query is ignored: only the URL param is used', async () => {
  const req = { user: { id: outsider.id }, params: { orgId: orgA.id }, body: { organizationId: orgB.id }, query: { organizationId: orgB.id } };
  expect((await run(authorizeOrg('VIEWER'), req)).status).toBe(404);
});
test('no authenticated user -> 401, never a crash', async () => {
  expect((await run(authorizeOrg('VIEWER'), { params: { orgId: orgA.id } })).status).toBe(401);
});
test('malformed org ids are 404', async () => {
  for (const orgId of [undefined, '', 'x'.repeat(65), ['a'], { $ne: 1 }]) {
    expect((await run(authorizeOrg('VIEWER'), { user: { id: owner.id }, params: { orgId } })).status).toBe(404);
  }
});
test('a typo in the required role fails at wiring time, not silently', () => {
  expect(() => authorizeOrg('ADMN')).toThrow();
});
test('mount-level gate + per-route check: second call reuses the lookup but still enforces the role', async () => {
  const { state } = require('../helpers/fakePrisma');
  const req = { user: { id: viewer.id }, params: { orgId: orgA.id } };
  expect(await run(authorizeOrg('VIEWER'), req)).toBeUndefined();
  // Remove the row: a fresh database lookup would now answer 404; reuse within the request answers 403.
  state.rows.membership = state.rows.membership.filter((m) => m.userId !== viewer.id);
  const e = await run(authorizeOrg('ADMIN'), req);
  expect(e.status).toBe(403);
});
test('a pre-set req.membership for another org/user is NOT trusted', async () => {
  const req = { user: { id: outsider.id }, params: { orgId: orgA.id }, membership: { userId: outsider.id, organizationId: orgB.id, role: 'OWNER', organization: orgB } };
  expect((await run(authorizeOrg('VIEWER'), req)).status).toBe(404);
});
test('a pre-set req.membership belonging to a DIFFERENT user of the same org is NOT trusted', async () => {
  const ownerRow = state_rows().find((m) => m.userId === owner.id);
  const req = { user: { id: outsider.id }, params: { orgId: orgA.id }, membership: { ...ownerRow, organization: orgA } };
  expect((await run(authorizeOrg('VIEWER'), req)).status).toBe(404); // outsider is not in A; the owner's row must not be reused
  expect(req.org).toBeUndefined();
});
function state_rows() { return require('../helpers/fakePrisma').state.rows.membership; }
