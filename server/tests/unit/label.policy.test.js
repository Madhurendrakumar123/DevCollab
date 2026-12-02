const policy = require('../../src/policies/label.policy');

const ROLES = ['VIEWER', 'MEMBER', 'ADMIN', 'OWNER'];
const allowed = (fn) => ROLES.filter((r) => policy[fn](r));

test('viewers can list, members can also create, admins can edit and delete', () => {
  expect(allowed('canView')).toEqual(ROLES);
  expect(allowed('canCreate')).toEqual(['MEMBER', 'ADMIN', 'OWNER']);
  expect(allowed('canUpdate')).toEqual(['ADMIN', 'OWNER']);
  expect(allowed('canDelete')).toEqual(['ADMIN', 'OWNER']);
});
test('MIN_ROLE matches the predicates', () => {
  expect(policy.MIN_ROLE).toEqual({ view: 'VIEWER', create: 'MEMBER', update: 'ADMIN', delete: 'ADMIN' });
});
