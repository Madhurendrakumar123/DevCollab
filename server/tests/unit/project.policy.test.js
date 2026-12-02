const policy = require('../../src/policies/project.policy');

const ROLES = ['VIEWER', 'MEMBER', 'ADMIN', 'OWNER'];
const allowed = (fn) => ROLES.filter((r) => policy[fn](r));

test('everyone in the org can view projects and their members', () => {
  expect(allowed('canView')).toEqual(ROLES);
  expect(allowed('canViewMembers')).toEqual(ROLES);
});
test('only admins and owners can create, update, archive, delete or manage members', () => {
  for (const fn of ['canCreate', 'canUpdate', 'canArchive', 'canDelete', 'canManageMembers']) expect(allowed(fn)).toEqual(['ADMIN', 'OWNER']);
});
test('unknown or missing roles are denied', () => {
  expect(policy.canView(undefined)).toBe(false);
  expect(policy.canUpdate('GUEST')).toBe(false);
});
test('MIN_ROLE is the table the predicates are built from', () => {
  expect(policy.MIN_ROLE.create).toBe('ADMIN');
  expect(policy.MIN_ROLE.view).toBe('VIEWER');
  expect(Object.isFrozen(policy.MIN_ROLE)).toBe(true);
});
test('archived projects are not writable', () => {
  expect(policy.isArchived({ status: 'ARCHIVED' })).toBe(true);
  expect(policy.isWritable({ status: 'ARCHIVED' })).toBe(false);
  expect(policy.isWritable({ status: 'ACTIVE' })).toBe(true);
  expect(policy.isArchived(undefined)).toBe(false);
});
