const org = require('../../src/policies/organization.policy');
const issue = require('../../src/policies/issue.policy');
const { atLeast } = require('../../src/shared/constants/roles');

test('role ranking', () => {
  expect(atLeast('ADMIN', 'MEMBER')).toBe(true);
  expect(atLeast('VIEWER', 'MEMBER')).toBe(false);
});
test('admin cannot create owners or modify admins', () => {
  expect(org.canAssignRole('ADMIN', 'MEMBER', 'OWNER')).toBe(false);
  expect(org.canAssignRole('ADMIN', 'ADMIN', 'MEMBER')).toBe(false);
  expect(org.canAssignRole('ADMIN', 'MEMBER', 'VIEWER')).toBe(true);
});
test('owner can assign anything; members cannot assign', () => {
  expect(org.canAssignRole('OWNER', 'ADMIN', 'OWNER')).toBe(true);
  expect(org.canAssignRole('MEMBER', 'VIEWER', 'MEMBER')).toBe(false);
});
test('issue delete: reporter or admin', () => {
  expect(issue.canDelete('MEMBER', { reporterId: 'u1' }, 'u1')).toBe(true);
  expect(issue.canDelete('MEMBER', { reporterId: 'u2' }, 'u1')).toBe(false);
  expect(issue.canDelete('ADMIN', { reporterId: 'u2' }, 'u1')).toBe(true);
});
