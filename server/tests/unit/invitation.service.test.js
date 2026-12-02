global.__sendEmail = jest.fn();
jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
jest.mock('../../src/config/env', () => ({ CLIENT_URL: 'http://localhost:5173,https://app.example.com/' }));
jest.mock('../../src/infrastructure/queue/email.queue', () => ({ sendEmail: global.__sendEmail }));
const { reset, seed, state } = require('../helpers/fakePrisma');
const { hashToken } = require('../../src/shared/utils/tokens');
const service = require('../../src/modules/invitations/invitation.service');
const sendEmail = global.__sendEmail;

const tokenFromEmail = () => /token=([a-f0-9]+)/.exec(sendEmail.mock.calls.at(-1)[0].text)[1];
let org; let owner; let admin; let member; let viewer; let invitee;
beforeEach(() => {
  reset(); sendEmail.mockReset(); sendEmail.mockResolvedValue(undefined);
  org = seed.org({ name: 'Acme' });
  [owner, admin, member, viewer] = [0, 1, 2, 3].map(() => seed.user());
  invitee = seed.user({ email: 'new@x.test' });
  seed.member(org.id, owner.id, 'OWNER'); seed.member(org.id, admin.id, 'ADMIN');
  seed.member(org.id, member.id, 'MEMBER'); seed.member(org.id, viewer.id, 'VIEWER');
});
const invitationsOf = (orgId) => state.rows.invitation.filter((i) => i.organizationId === orgId);

describe('create', () => {
  test('admin invites; only a hash is stored; link uses the first CLIENT_URL entry', async () => {
    const r = await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' });
    expect(r).toMatchObject({ email: 'new@x.test', role: 'MEMBER' });
    expect(r.tokenHash).toBeUndefined();
    const t = tokenFromEmail();
    expect(invitationsOf(org.id)[0].tokenHash).toBe(hashToken(t));
    expect(JSON.stringify(invitationsOf(org.id))).not.toContain(t);
    expect(sendEmail.mock.calls[0][0].text).toContain('http://localhost:5173/invite?token=');
    const days = (new Date(r.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
  });
  test('members and viewers cannot invite', async () => {
    for (const u of [member, viewer]) await expect(service.invite({ userId: u.id }, org, { email: 'a@x.test', role: 'VIEWER' })).rejects.toMatchObject({ status: 403 });
    expect(sendEmail).not.toHaveBeenCalled();
  });
  test('cannot invite as OWNER, even as owner (defence in depth beyond the zod schema)', async () => {
    await expect(service.invite({ userId: owner.id }, org, { email: 'a@x.test', role: 'OWNER' })).rejects.toMatchObject({ status: 403 });
  });
  test('a demoted admin (stale request snapshot) cannot invite', async () => {
    state.rows.membership.find((m) => m.userId === admin.id).role = 'VIEWER';
    await expect(service.invite({ userId: admin.id }, org, { email: 'a@x.test', role: 'MEMBER' })).rejects.toMatchObject({ status: 403 });
  });
  test('existing members (case-insensitively) cannot be invited', async () => {
    const m = state.rows.user.find((u) => u.id === member.id);
    await expect(service.invite({ userId: admin.id }, org, { email: m.email.toUpperCase(), role: 'MEMBER' })).rejects.toMatchObject({ status: 409 });
  });
  test('duplicate pending invitation is a 409; an expired one does not block', async () => {
    await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' });
    await expect(service.invite({ userId: admin.id }, org, { email: 'NEW@x.test', role: 'VIEWER' })).rejects.toMatchObject({ status: 409 });
    invitationsOf(org.id)[0].expiresAt = new Date(Date.now() - 1000);
    await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'VIEWER' });
    expect(invitationsOf(org.id).map((i) => i.status).sort()).toEqual(['EXPIRED', 'PENDING']);
  });
  test('RACE: two concurrent invites for the same address -> exactly one pending invitation', async () => {
    const r = await Promise.allSettled([1, 2].map(() => service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' })));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(invitationsOf(org.id).filter((i) => i.status === 'PENDING')).toHaveLength(1);
  });
  test('email queue failure: invitation is rolled back to REVOKED, caller gets 502, re-invite works', async () => {
    sendEmail.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' })).rejects.toMatchObject({ status: 502, code: 'EMAIL_FAILED' });
    expect(invitationsOf(org.id)[0].status).toBe('REVOKED');
    await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' });
  });
});

describe('list / revoke', () => {
  test('list shows only live invitations of this org, without token hashes', async () => {
    const other = seed.org();
    seed.invitation({ organizationId: other.id, email: 'o@x.test', tokenHash: 'h1' });
    seed.invitation({ organizationId: org.id, email: 'live@x.test', tokenHash: 'h2' });
    seed.invitation({ organizationId: org.id, email: 'old@x.test', tokenHash: 'h3', expiresAt: new Date(Date.now() - 1000) });
    seed.invitation({ organizationId: org.id, email: 'done@x.test', tokenHash: 'h4', status: 'ACCEPTED' });
    const list = await service.list(org.id);
    expect(list.map((i) => i.email)).toEqual(['live@x.test']);
    expect(JSON.stringify(list)).not.toContain('tokenHash');
    expect(state.rows.invitation.find((i) => i.tokenHash === 'h3').status).toBe('EXPIRED');
  });
  test('admin revokes; revoked token can no longer be accepted', async () => {
    await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role: 'MEMBER' });
    const t = tokenFromEmail();
    await service.revoke({ userId: admin.id }, org.id, invitationsOf(org.id)[0].id);
    expect(invitationsOf(org.id)[0].status).toBe('REVOKED');
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ status: 400, message: 'Invalid invitation' });
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
  });
  test('members cannot revoke; an admin cannot revoke an OWNER-role invitation', async () => {
    const i = seed.invitation({ organizationId: org.id, email: 'a@x.test', tokenHash: 'h5' });
    await expect(service.revoke({ userId: member.id }, org.id, i.id)).rejects.toMatchObject({ status: 403 });
    expect(state.rows.invitation.find((x) => x.id === i.id).status).toBe('PENDING');
    const o = seed.invitation({ organizationId: org.id, email: 'b@x.test', tokenHash: 'h6', role: 'OWNER' });
    await expect(service.revoke({ userId: admin.id }, org.id, o.id)).rejects.toMatchObject({ status: 403 });
  });
  test("another org's admin cannot revoke this org's invitation (404, unchanged)", async () => {
    const orgB = seed.org(); const bAdmin = seed.user(); seed.member(orgB.id, bAdmin.id, 'ADMIN');
    const i = seed.invitation({ organizationId: org.id, email: 'a@x.test', tokenHash: 'h7' });
    await expect(service.revoke({ userId: bAdmin.id }, orgB.id, i.id)).rejects.toMatchObject({ status: 404 });
    expect(state.rows.invitation.find((x) => x.id === i.id).status).toBe('PENDING');
  });
  test('cannot revoke an already accepted/revoked invitation', async () => {
    const i = seed.invitation({ organizationId: org.id, email: 'a@x.test', tokenHash: 'h8', status: 'ACCEPTED' });
    await expect(service.revoke({ userId: admin.id }, org.id, i.id)).rejects.toMatchObject({ status: 404 });
    expect(state.rows.invitation.find((x) => x.id === i.id).status).toBe('ACCEPTED');
  });
});

describe('accept', () => {
  const invite = async (role = 'MEMBER') => { await service.invite({ userId: admin.id }, org, { email: 'new@x.test', role }); return tokenFromEmail(); };
  test('happy path: membership with the invited role, invitation ACCEPTED, org id returned', async () => {
    const t = await invite('VIEWER');
    expect(await service.accept({ id: invitee.id }, t)).toEqual({ organizationId: org.id });
    expect(state.rows.membership.find((m) => m.userId === invitee.id && m.organizationId === org.id).role).toBe('VIEWER');
    expect(invitationsOf(org.id)[0].status).toBe('ACCEPTED');
  });
  test('single use: a second accept fails, and concurrent accepts create exactly one membership', async () => {
    const t = await invite();
    const r = await Promise.allSettled([service.accept({ id: invitee.id }, t), service.accept({ id: invitee.id }, t)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(state.rows.membership.filter((m) => m.userId === invitee.id)).toHaveLength(1);
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ status: 400 });
  });
  test('wrong account (different email) is refused and the invitation stays usable', async () => {
    const t = await invite(); const stranger = seed.user({ email: 'stranger@x.test' });
    await expect(service.accept({ id: stranger.id }, t)).rejects.toMatchObject({ status: 403 });
    expect(state.rows.membership.some((m) => m.userId === stranger.id)).toBe(false);
    expect(invitationsOf(org.id)[0].status).toBe('PENDING');
    await service.accept({ id: invitee.id }, t);
  });
  test('email match is case-insensitive', async () => {
    const t = await invite(); state.rows.user.find((u) => u.id === invitee.id).email = 'New@X.test';
    await service.accept({ id: invitee.id }, t);
  });
  test('unverified email cannot accept (a leaked link + a squatted address is not enough)', async () => {
    const t = await invite(); state.rows.user.find((u) => u.id === invitee.id).emailVerified = false;
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ status: 403, code: 'EMAIL_NOT_VERIFIED' });
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
  });
  test('expired: rejected and marked EXPIRED', async () => {
    const t = await invite(); invitationsOf(org.id)[0].expiresAt = new Date(Date.now() - 1000);
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ status: 400, message: 'Invitation expired' });
    expect(invitationsOf(org.id)[0].status).toBe('EXPIRED');
  });
  test('garbage / unknown / short tokens are rejected', async () => {
    await expect(service.accept({ id: invitee.id }, 'a'.repeat(64))).rejects.toMatchObject({ status: 400 });
  });
  test('an invitation row carrying OWNER can never be redeemed', async () => {
    seed.invitation({ organizationId: org.id, email: 'new@x.test', tokenHash: hashToken('o'.repeat(40)), role: 'OWNER' });
    await expect(service.accept({ id: invitee.id }, 'o'.repeat(40))).rejects.toMatchObject({ status: 400, message: 'Invalid invitation' });
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
    expect(invitationsOf(org.id)[0].status).toBe('PENDING'); // rejected on its own merits, not because it was consumed
  });
  test('existing member cannot use an invite to change their role; invitation is not consumed', async () => {
    const t = await invite('ADMIN');
    seed.member(org.id, invitee.id, 'VIEWER');
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ status: 409 });
    expect(state.rows.membership.find((m) => m.userId === invitee.id).role).toBe('VIEWER');
    expect(invitationsOf(org.id)[0].status).toBe('PENDING');
  });
  test('ATOMIC: if creating the membership fails, the invitation is NOT burned', async () => {
    const t = await invite(); state.failNext = 'membership.create';
    await expect(service.accept({ id: invitee.id }, t)).rejects.toMatchObject({ code: 'P2002' });
    expect(invitationsOf(org.id)[0].status).toBe('PENDING');
    await service.accept({ id: invitee.id }, t); // retry succeeds
  });
  test('deleted account holding a valid token -> 401, not a crash', async () => {
    const t = await invite();
    await expect(service.accept({ id: 'ghost' }, t)).rejects.toMatchObject({ status: 401 });
  });
  test("a token from org A grants nothing in org B", async () => {
    const orgB = seed.org(); const t = await invite();
    await service.accept({ id: invitee.id }, t);
    expect(state.rows.membership.some((m) => m.userId === invitee.id && m.organizationId === orgB.id)).toBe(false);
  });
});

describe('redeem (the atomic guard itself)', () => {
  const repo = require('../../src/modules/invitations/invitation.repository');
  // `stale` mimics the copy accept() read before something else changed the invitation.
  const setup = (patch) => { const i = seed.invitation({ organizationId: org.id, email: 'new@x.test', tokenHash: 'hx' }); const stale = { ...i }; Object.assign(state.rows.invitation.find((x) => x.id === i.id), patch); return stale; };
  test('revoked between read and redeem -> GONE, no membership', async () => {
    expect(await repo.redeem(setup({ status: 'REVOKED' }), invitee.id)).toBe('GONE');
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
  });
  test('already accepted -> GONE, no membership', async () => {
    expect(await repo.redeem(setup({ status: 'ACCEPTED' }), invitee.id)).toBe('GONE');
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
  });
  test('expired between read and redeem -> GONE, no membership', async () => {
    expect(await repo.redeem(setup({ expiresAt: new Date(Date.now() - 1) }), invitee.id)).toBe('GONE');
    expect(state.rows.membership.some((m) => m.userId === invitee.id)).toBe(false);
  });
  test('live invitation -> OK', async () => {
    expect(await repo.redeem(setup({}), invitee.id)).toBe('OK');
  });
});
