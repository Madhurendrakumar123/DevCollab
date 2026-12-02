const pv = require('../../src/modules/projects/project.validation');
const lv = require('../../src/modules/labels/label.validation');

const ok = (schema, input) => schema.safeParse(input).success;
const parse = (schema, input) => schema.parse(input);

describe('project validation', () => {
  test('create: accepts a valid project and trims the name', () => {
    expect(parse(pv.create.body, { name: '  Platform  ', key: 'DEV' }).name).toBe('Platform');
  });
  test('create: rejects bad keys, short names and bad dates', () => {
    expect(ok(pv.create.body, { name: 'Platform', key: 'dev' })).toBe(false);
    expect(ok(pv.create.body, { name: 'Platform', key: 'D' })).toBe(false);
    expect(ok(pv.create.body, { name: 'Platform', key: 'TOOLONGKEY' })).toBe(false);
    expect(ok(pv.create.body, { name: ' a ', key: 'DEV' })).toBe(false);
    expect(ok(pv.create.body, { name: 'Platform', key: 'DEV', deadline: 'not-a-date' })).toBe(false);
  });
  test('create: strips fields a client must not set (organizationId, status, issueCounter)', () => {
    const out = parse(pv.create.body, { name: 'Platform', key: 'DEV', organizationId: 'evil', status: 'ARCHIVED', issueCounter: 99 });
    expect(out).toEqual({ name: 'Platform', key: 'DEV' });
  });
  test('update: key can not be changed, empty patch is rejected, status limited to the enum', () => {
    expect(parse(pv.update.body, { key: 'NEW', name: 'Renamed' })).toEqual({ name: 'Renamed' });
    expect(ok(pv.update.body, {})).toBe(false);
    expect(ok(pv.update.body, { key: 'NEW' })).toBe(false); // stripped -> empty -> rejected
    expect(ok(pv.update.body, { status: 'DELETED' })).toBe(false);
    expect(ok(pv.update.body, { status: 'ARCHIVED' })).toBe(true);
    expect(ok(pv.update.body, { description: null, deadline: null })).toBe(true);
  });
  test('list query: filters, sort and bounds', () => {
    expect(ok(pv.list.query, {})).toBe(true);
    expect(parse(pv.list.query, { page: '2', limit: '10', status: 'ACTIVE', q: ' dev ' })).toEqual({ page: 2, limit: 10, status: 'ACTIVE', q: 'dev' });
    expect(ok(pv.list.query, { limit: '101' })).toBe(false);
    expect(ok(pv.list.query, { limit: '0' })).toBe(false);
    expect(ok(pv.list.query, { page: '-1' })).toBe(false);
    expect(ok(pv.list.query, { status: 'DELETED' })).toBe(false);
    expect(ok(pv.list.query, { sort: 'password' })).toBe(false);
    expect(ok(pv.list.query, { status: ['ACTIVE', 'ARCHIVED'] })).toBe(false);
  });
  test('params keep unrelated keys (orgId) and reject oversized ids', () => {
    expect(parse(pv.projectParams.params, { orgId: 'o1', projectId: 'p1' })).toEqual({ orgId: 'o1', projectId: 'p1' });
    expect(ok(pv.projectParams.params, { projectId: 'x'.repeat(65) })).toBe(false);
    expect(ok(pv.addMember.body, { membershipId: '' })).toBe(false);
  });
});

describe('label validation', () => {
  test('create: trims names, validates hex colors', () => {
    expect(parse(lv.create.body, { name: '  bug ', color: '#ff0000' })).toEqual({ name: 'bug', color: '#ff0000' });
    expect(ok(lv.create.body, { name: 'bug' })).toBe(true);
    expect(ok(lv.create.body, { name: '   ' })).toBe(false);
    expect(ok(lv.create.body, { name: 'x'.repeat(41) })).toBe(false);
    expect(ok(lv.create.body, { name: 'bug', color: 'red' })).toBe(false);
    expect(ok(lv.create.body, { name: 'bug', color: '#fff' })).toBe(false);
  });
  test('create: organizationId in the body is ignored', () => {
    expect(parse(lv.create.body, { name: 'bug', organizationId: 'evil' })).toEqual({ name: 'bug' });
  });
  test('update: needs at least one field', () => {
    expect(ok(lv.update.body, {})).toBe(false);
    expect(ok(lv.update.body, { color: '#00ff00' })).toBe(true);
    expect(ok(lv.update.body, { name: '' })).toBe(false);
  });
  test('list query', () => {
    expect(parse(lv.list.query, { q: ' b ', withCounts: 'true', page: '1' })).toEqual({ q: 'b', withCounts: 'true', page: 1 });
    expect(ok(lv.list.query, { withCounts: 'yes' })).toBe(false);
    expect(ok(lv.list.query, { limit: '500' })).toBe(false);
  });
});
