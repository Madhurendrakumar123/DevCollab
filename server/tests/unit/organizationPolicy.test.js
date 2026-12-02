const policy = require('../../src/policies/organization.policy');

const ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];

// Independent spec of canAssignRole, written as literal rules rather than a copy of the implementation.
function expectedAssign(actor, target, next) {
  if (actor === 'OWNER') return true;
  if (actor === 'ADMIN') return ['MEMBER', 'VIEWER'].includes(target) && ['ADMIN', 'MEMBER', 'VIEWER'].includes(next);
  return false; // MEMBER and VIEWER can never assign roles
}

describe('canAssignRole (full 4x4x4 matrix)', () => {
  for (const actor of ROLES) for (const target of ROLES) for (const next of ROLES) {
    test(`${actor} changing ${target} -> ${next} is ${expectedAssign(actor, target, next) ? 'allowed' : 'denied'}`, () => {
      expect(policy.canAssignRole(actor, target, next)).toBe(expectedAssign(actor, target, next));
    });
  }
});

describe('canRemoveMember', () => {
  test('anyone may leave, whatever their role', () => {
    for (const r of ROLES) expect(policy.canRemoveMember(r, r, true)).toBe(true);
  });
  test('viewers and members cannot remove others', () => {
    for (const actor of ['MEMBER', 'VIEWER']) for (const t of ROLES) expect(policy.canRemoveMember(actor, t, false)).toBe(false);
  });
  test('admins remove members/viewers only', () => {
    expect(policy.canRemoveMember('ADMIN', 'MEMBER', false)).toBe(true);
    expect(policy.canRemoveMember('ADMIN', 'VIEWER', false)).toBe(true);
    expect(policy.canRemoveMember('ADMIN', 'ADMIN', false)).toBe(false);
    expect(policy.canRemoveMember('ADMIN', 'OWNER', false)).toBe(false);
  });
  test('owners remove anyone', () => {
    for (const t of ROLES) expect(policy.canRemoveMember('OWNER', t, false)).toBe(true);
  });
});

describe('invitations', () => {
  test('nobody can invite an OWNER, not even an owner', () => {
    for (const a of ROLES) expect(policy.canInvite(a, 'OWNER')).toBe(false);
  });
  test('members/viewers cannot invite at all', () => {
    for (const a of ['MEMBER', 'VIEWER']) for (const r of ['ADMIN', 'MEMBER', 'VIEWER']) expect(policy.canInvite(a, r)).toBe(false);
  });
  test('admins and owners can invite up to ADMIN (matches client InviteDialog)', () => {
    for (const a of ['ADMIN', 'OWNER']) for (const r of ['ADMIN', 'MEMBER', 'VIEWER']) expect(policy.canInvite(a, r)).toBe(true);
  });
  test('revoking mirrors inviting; only an owner could touch an OWNER invitation', () => {
    expect(policy.canManageInvitation('MEMBER', 'VIEWER')).toBe(false);
    expect(policy.canManageInvitation('ADMIN', 'MEMBER')).toBe(true);
    expect(policy.canManageInvitation('ADMIN', 'OWNER')).toBe(false);
    expect(policy.canManageInvitation('OWNER', 'OWNER')).toBe(true);
  });
});

describe('org-level capabilities', () => {
  test('view / manage / delete', () => {
    expect(policy.canView('VIEWER')).toBe(true);
    expect(policy.canManageMembers('MEMBER')).toBe(false);
    expect(policy.canManageMembers('ADMIN')).toBe(true);
    expect(policy.canManageSettings('ADMIN')).toBe(true);
    expect(policy.canDelete('ADMIN')).toBe(false);
    expect(policy.canDelete('OWNER')).toBe(true);
  });
  test('unknown roles get nothing', () => {
    expect(policy.canView('HACKER')).toBe(false);
    expect(policy.canAssignRole('HACKER', 'MEMBER', 'VIEWER')).toBe(false);
    expect(policy.canDelete(undefined)).toBe(false);
  });
});
