const p = require('../../src/policies/issue.policy');

test('viewers can read but not write', () => {
  expect(p.canView('VIEWER')).toBe(true);
  expect(p.canCreate('VIEWER')).toBe(false);
  expect(p.canUpdate('VIEWER')).toBe(false);
  expect(p.canComment('VIEWER')).toBe(false);
  expect(p.canDelete('VIEWER', { reporterId: 'u1' }, 'u1')).toBe(false);
});
test('members create/update; delete only their own', () => {
  expect(p.canCreate('MEMBER')).toBe(true);
  expect(p.canUpdate('MEMBER')).toBe(true);
  expect(p.canDelete('MEMBER', { reporterId: 'u1' }, 'u1')).toBe(true);
  expect(p.canDelete('MEMBER', { reporterId: 'u2' }, 'u1')).toBe(false);
});
test('admins and owners delete anything', () => {
  expect(p.canDelete('ADMIN', { reporterId: 'u2' }, 'u1')).toBe(true);
  expect(p.canDelete('OWNER', { reporterId: 'u2' }, 'u1')).toBe(true);
});
test('missing actor or reporter never grants member delete', () => {
  expect(p.canDelete('MEMBER', {}, undefined)).toBe(false);
  expect(p.canDelete('MEMBER', undefined, 'u1')).toBe(false);
});
