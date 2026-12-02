const v = require('../../src/modules/notifications/notification.validation');

const ok = (schema, data) => schema.safeParse(data).success;

test('preferences: accepts known types with a channel flag', () => {
  expect(ok(v.preferences.body, { preferences: [{ type: 'MENTION', email: false }, { type: 'COMMENT', inApp: true, email: true }] })).toBe(true);
});
test('preferences: rejects unknown type, empty list, no flags, duplicates, non-boolean', () => {
  expect(ok(v.preferences.body, { preferences: [{ type: 'NOPE', email: true }] })).toBe(false);
  expect(ok(v.preferences.body, { preferences: [] })).toBe(false);
  expect(ok(v.preferences.body, { preferences: [{ type: 'MENTION' }] })).toBe(false);
  expect(ok(v.preferences.body, { preferences: [{ type: 'MENTION', email: true }, { type: 'MENTION', email: false }] })).toBe(false);
  expect(ok(v.preferences.body, { preferences: [{ type: 'MENTION', email: 'yes' }] })).toBe(false);
});
test('list query: unread must be true|false and limit is bounded', () => {
  expect(v.list.query.parse({ unread: 'true', limit: '10' })).toEqual({ unread: true, limit: 10 });
  expect(ok(v.list.query, { unread: 'maybe' })).toBe(false);
  expect(ok(v.list.query, { limit: '1000' })).toBe(false);
});
test('comment body is trimmed and must not be blank', () => {
  const c = require('../../src/modules/comments/comment.validation');
  expect(c.body.parse({ body: '  hi  ' })).toEqual({ body: 'hi' });
  expect(ok(c.body, { body: '   ' })).toBe(false);
  expect(ok(c.body, { body: 'x'.repeat(10001) })).toBe(false);
});
