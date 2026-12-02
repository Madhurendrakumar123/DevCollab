jest.mock('../../src/infrastructure/database/prisma', () => require('../helpers/fakePrisma').prisma);
const fake = require('../helpers/fakePrisma');
const { reset, seed, state } = fake;
const service = require('../../src/modules/memberships/membership.service');

const rolesIn = (orgId) => Object.fromEntries(state.rows.membership.filter((m) => m.organizationId === orgId).map((m) => [m.userId, m.role]));
let org; let owner; let owner2; let admin; let admin2; let member; let viewer; let mOwner; let mOwner2; let mAdmin; let mAdmin2; let mMember; let mViewer;
beforeEach(() => {
  reset();
  org = seed.org();
  [owner, owner2, admin, admin2, member, viewer] = [0, 1, 2, 3, 4, 5].map(() => seed.user());
  mOwner = seed.member(org.id, owner.id, 'OWNER'); mOwner2 = seed.member(org.id, owner2.id, 'OWNER');
  mAdmin = seed.member(org.id, admin.id, 'ADMIN'); mAdmin2 = seed.member(org.id, admin2.id, 'ADMIN');
  mMember = seed.member(org.id, member.id, 'MEMBER'); mViewer = seed.member(org.id, viewer.id, 'VIEWER');
});

describe('changeRole: escalation prevention', () => {
  test('admin cannot grant OWNER', async () => {
    await expect(service.changeRole({ userId: admin.id }, org.id, mMember.id, 'OWNER')).rejects.toMatchObject({ status: 403 });
    expect(rolesIn(org.id)[member.id]).toBe('MEMBER');
  });
  test('admin cannot modify another admin or an owner', async () => {
    await expect(service.changeRole({ userId: admin.id }, org.id, mAdmin2.id, 'VIEWER')).rejects.toMatchObject({ status: 403 });
    await expect(service.changeRole({ userId: admin.id }, org.id, mOwner.id, 'VIEWER')).rejects.toMatchObject({ status: 403 });
  });
  test('admin cannot promote themselves to owner or change their own role', async () => {
    await expect(service.changeRole({ userId: admin.id }, org.id, mAdmin.id, 'OWNER')).rejects.toMatchObject({ status: 403 });
    await expect(service.changeRole({ userId: admin.id }, org.id, mAdmin.id, 'VIEWER')).rejects.toMatchObject({ status: 403 });
  });
  test('member and viewer cannot change anyone, including themselves', async () => {
    await expect(service.changeRole({ userId: member.id }, org.id, mMember.id, 'ADMIN')).rejects.toMatchObject({ status: 403 });
    await expect(service.changeRole({ userId: viewer.id }, org.id, mViewer.id, 'OWNER')).rejects.toMatchObject({ status: 403 });
    expect(rolesIn(org.id)[viewer.id]).toBe('VIEWER');
  });
  test('admin can move a member to viewer; owner can make an owner', async () => {
    const r = await service.changeRole({ userId: admin.id }, org.id, mMember.id, 'VIEWER');
    expect(r.role).toBe('VIEWER');
    expect(r.user.email).toBeTruthy();
    expect((await service.changeRole({ userId: owner.id }, org.id, mViewer.id, 'OWNER')).role).toBe('OWNER');
  });
  test('stale snapshot: an admin demoted a moment ago loses their power (role re-read in the lock)', async () => {
    state.rows.membership.find((m) => m.userId === admin.id).role = 'MEMBER'; // demoted after the middleware ran
    await expect(service.changeRole({ userId: admin.id, role: 'ADMIN' }, org.id, mMember.id, 'VIEWER')).rejects.toMatchObject({ status: 403 });
  });
  test('an actor who has been removed gets 404 and changes nothing', async () => {
    state.rows.membership = state.rows.membership.filter((m) => m.userId !== admin.id);
    await expect(service.changeRole({ userId: admin.id }, org.id, mMember.id, 'VIEWER')).rejects.toMatchObject({ status: 404 });
  });
  test('same-role change is a harmless no-op', async () => {
    expect((await service.changeRole({ userId: admin.id }, org.id, mMember.id, 'MEMBER')).role).toBe('MEMBER');
  });
});

describe('last-owner invariant', () => {
  test('sole owner cannot demote themselves', async () => {
    state.rows.membership = state.rows.membership.filter((m) => m.id !== mOwner2.id);
    await expect(service.changeRole({ userId: owner.id }, org.id, mOwner.id, 'ADMIN')).rejects.toMatchObject({ status: 400 });
    expect(rolesIn(org.id)[owner.id]).toBe('OWNER');
  });
  test('sole owner cannot leave', async () => {
    state.rows.membership = state.rows.membership.filter((m) => m.id !== mOwner2.id);
    await expect(service.remove({ userId: owner.id }, org.id, mOwner.id)).rejects.toMatchObject({ status: 400 });
    expect(rolesIn(org.id)[owner.id]).toBe('OWNER');
  });
  test('with two owners one may step down / leave', async () => {
    await service.changeRole({ userId: owner.id }, org.id, mOwner.id, 'ADMIN');
    expect(rolesIn(org.id)[owner.id]).toBe('ADMIN');
    await expect(service.remove({ userId: owner2.id }, org.id, mOwner2.id)).rejects.toMatchObject({ status: 400 }); // now the only owner
  });
  test('RACE: two owners demote each other concurrently -> exactly one wins, one owner remains', async () => {
    const results = await Promise.allSettled([
      service.changeRole({ userId: owner.id }, org.id, mOwner2.id, 'MEMBER'),
      service.changeRole({ userId: owner2.id }, org.id, mOwner.id, 'MEMBER'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(Object.values(rolesIn(org.id)).filter((r) => r === 'OWNER')).toHaveLength(1);
  });
  test('RACE: two owners remove each other concurrently -> one owner remains', async () => {
    await Promise.allSettled([service.remove({ userId: owner.id }, org.id, mOwner2.id), service.remove({ userId: owner2.id }, org.id, mOwner.id)]);
    expect(Object.values(rolesIn(org.id)).filter((r) => r === 'OWNER')).toHaveLength(1);
  });
  test('CONTROL: with the lock disabled the same race DOES leave the org ownerless (proves the test can detect it)', async () => {
    state.lockingEnabled = false;
    await Promise.allSettled([
      service.changeRole({ userId: owner.id }, org.id, mOwner2.id, 'MEMBER'),
      service.changeRole({ userId: owner2.id }, org.id, mOwner.id, 'MEMBER'),
    ]);
    expect(Object.values(rolesIn(org.id)).filter((r) => r === 'OWNER')).toHaveLength(0);
  });
  test('every mutation takes the organization row lock', async () => {
    await service.changeRole({ userId: owner.id }, org.id, mMember.id, 'VIEWER');
    await service.remove({ userId: owner.id }, org.id, mViewer.id);
    expect(state.queryLog).toHaveLength(2);
    expect(state.queryLog[0].sql).toContain('FOR UPDATE');
    expect(state.queryLog[0].values).toEqual([org.id]);
  });
});

describe('remove', () => {
  test('member can leave; viewer can leave', async () => {
    await service.remove({ userId: member.id }, org.id, mMember.id);
    await service.remove({ userId: viewer.id }, org.id, mViewer.id);
    expect(rolesIn(org.id)[member.id]).toBeUndefined();
  });
  test('member/viewer cannot remove others', async () => {
    await expect(service.remove({ userId: member.id }, org.id, mViewer.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.remove({ userId: viewer.id }, org.id, mMember.id)).rejects.toMatchObject({ status: 403 });
  });
  test('admin removes member/viewer but not admin/owner', async () => {
    await service.remove({ userId: admin.id }, org.id, mMember.id);
    await expect(service.remove({ userId: admin.id }, org.id, mAdmin2.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.remove({ userId: admin.id }, org.id, mOwner.id)).rejects.toMatchObject({ status: 403 });
    expect(rolesIn(org.id)[admin2.id]).toBe('ADMIN');
  });
  test('unknown membership id -> 404', async () => {
    await expect(service.remove({ userId: owner.id }, org.id, 'nope')).rejects.toMatchObject({ status: 404 });
  });
});

describe('tenant isolation', () => {
  test("another org's membership id is 'not found' for change and remove, and is left untouched", async () => {
    const orgB = seed.org(); const bOwner = seed.user(); const bMember = seed.user();
    seed.member(orgB.id, bOwner.id, 'OWNER'); const mB = seed.member(orgB.id, bMember.id, 'MEMBER');
    // org A's owner targets org B's membership through org A's URL
    await expect(service.changeRole({ userId: owner.id }, org.id, mB.id, 'ADMIN')).rejects.toMatchObject({ status: 404 });
    await expect(service.remove({ userId: owner.id }, org.id, mB.id)).rejects.toMatchObject({ status: 404 });
    expect(rolesIn(orgB.id)[bMember.id]).toBe('MEMBER');
  });
  test('a user who is only in org B cannot act in org A even with a valid membership id of A', async () => {
    const orgB = seed.org(); const bOwner = seed.user(); seed.member(orgB.id, bOwner.id, 'OWNER');
    await expect(service.changeRole({ userId: bOwner.id }, org.id, mMember.id, 'VIEWER')).rejects.toMatchObject({ status: 404 });
    await expect(service.remove({ userId: bOwner.id }, org.id, mMember.id)).rejects.toMatchObject({ status: 404 });
    expect(rolesIn(org.id)[member.id]).toBe('MEMBER');
  });
  test('list returns only this organization and no password hashes', async () => {
    const orgB = seed.org(); seed.member(orgB.id, seed.user().id, 'OWNER');
    const list = await service.list(org.id);
    expect(list).toHaveLength(6);
    expect(list.every((m) => m.organizationId === org.id)).toBe(true);
    expect(JSON.stringify(list)).not.toContain('passwordHash');
  });
});
