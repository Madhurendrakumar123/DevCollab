const l = require('../../src/modules/pullRequests/pullRequest.logic');
const d = (s) => new Date(Date.UTC(2026, 0, 1, 0, 0, s));

describe('assessOrder', () => {
  const a = (o) => l.assessOrder({ action: 'edited', ...o });
  test('first sight is always applied', () => expect(a({ existing: null, incomingState: 'OPEN', incomingUpdatedAt: d(1) }).stale).toBe(false));
  test('merged is terminal', () => {
    expect(a({ existing: { state: 'MERGED' }, incomingState: 'OPEN', incomingUpdatedAt: d(99) }).stale).toBe(true);
    expect(a({ existing: { state: 'MERGED' }, incomingState: 'CLOSED' }).stale).toBe(true);
    expect(a({ existing: { state: 'MERGED' }, incomingState: 'MERGED' }).stale).toBe(false);
  });
  test('older timestamp is stale, equal or newer is applied', () => {
    const e = { state: 'OPEN', githubUpdatedAt: d(10) };
    expect(a({ existing: e, incomingState: 'CLOSED', incomingUpdatedAt: d(9) }).stale).toBe(true);
    expect(a({ existing: e, incomingState: 'CLOSED', incomingUpdatedAt: d(10) }).stale).toBe(false);
    expect(a({ existing: e, incomingState: 'CLOSED', incomingUpdatedAt: d(11) }).stale).toBe(false);
  });
  test('without timestamps the legacy state rule applies', () => {
    expect(a({ existing: { state: 'CLOSED' }, incomingState: 'OPEN' }).stale).toBe(true);
    expect(a({ existing: { state: 'CLOSED' }, incomingState: 'OPEN', action: 'reopened' }).stale).toBe(false);
  });
});

test('effectiveAction treats a newly linked OPEN PR like an opened one, but never rewrites real lifecycle actions', () => {
  expect(l.effectiveAction({ action: 'edited', state: 'OPEN', newlyLinked: true })).toBe('opened');
  expect(l.effectiveAction({ action: 'edited', state: 'MERGED', newlyLinked: true })).toBe('edited');
  expect(l.effectiveAction({ action: 'converted_to_draft', state: 'OPEN', newlyLinked: true })).toBe('converted_to_draft');
  expect(l.effectiveAction({ action: 'edited', state: 'OPEN', newlyLinked: false })).toBe('edited');
});

test('normalizeCommits validates shas, dedupes, caps and only keeps https urls', () => {
  const sha = 'a'.repeat(40);
  const out = l.normalizeCommits([{ id: sha, message: 'x'.repeat(5000), url: 'http://insecure', author: { username: 'u' } }, { id: sha }, { id: 'zz' }, null], d(0));
  expect(out).toHaveLength(1);
  expect(out[0].message).toHaveLength(2000);
  expect(out[0].url).toBe('');
  expect(out[0].committedAt).toEqual(d(0));
  expect(l.normalizeCommits(undefined)).toEqual([]);
});
