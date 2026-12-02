const l = require('../../src/modules/pullRequests/pullRequest.logic');

describe('issue key extraction', () => {
  test('finds keys in lowercase branch names and titles', () => {
    expect(l.extractKeys('feat/dev-12-add-oauth')).toEqual([{ key: 'DEV', number: 12 }]);
    expect(l.extractKeys('DEV-3: fix  (DEV-3 again)')).toEqual([{ key: 'DEV', number: 3 }]);
  });
  test('returns candidates for unrelated look-alikes; the caller only accepts keys of real projects', () => {
    expect(l.extractKeys('upgrade to utf-8')).toEqual([{ key: 'UTF', number: 8 }]);
  });
  test('only trusts closing keywords in the body', () => {
    expect(l.candidateKeys({ branch: 'main', title: 'Docs', body: 'relates to DEV-9. Closes DEV-4' })).toEqual([{ key: 'DEV', number: 4 }]);
  });
  test('branch beats title', () => {
    expect(l.candidateKeys({ branch: 'dev-1-x', title: 'DEV-2' })[0]).toEqual({ key: 'DEV', number: 1 });
  });
});

describe('transitions', () => {
  const t = (o) => l.decideTransition({ draft: false, otherOpenPrs: 0, ...o });
  test('opening a PR moves Todo/In Progress to In Review, a draft only to In Progress', () => {
    expect(t({ action: 'opened', state: 'OPEN', issueStatus: 'TODO' })).toBe('IN_REVIEW');
    expect(t({ action: 'opened', state: 'OPEN', issueStatus: 'IN_PROGRESS' })).toBe('IN_REVIEW');
    expect(t({ action: 'opened', state: 'OPEN', draft: true, issueStatus: 'TODO' })).toBe('IN_PROGRESS');
  });
  test('merging completes the issue', () => {
    expect(t({ action: 'closed', state: 'MERGED', issueStatus: 'IN_REVIEW' })).toBe('DONE');
    expect(t({ action: 'closed', state: 'MERGED', issueStatus: 'DONE' })).toBeNull();
  });
  test('closing without merge reopens work only if nothing else is in review', () => {
    expect(t({ action: 'closed', state: 'CLOSED', issueStatus: 'IN_REVIEW' })).toBe('IN_PROGRESS');
    expect(t({ action: 'closed', state: 'CLOSED', issueStatus: 'IN_REVIEW', otherOpenPrs: 1 })).toBeNull();
  });
  test('new commits never undo a manual move, and DONE is never reopened by a PR', () => {
    expect(t({ action: 'synchronize', state: 'OPEN', issueStatus: 'IN_PROGRESS' })).toBeNull();
    expect(t({ action: 'reopened', state: 'OPEN', issueStatus: 'DONE' })).toBeNull();
  });
  test('stale events are detected', () => {
    expect(l.isStaleEvent({ existingState: 'MERGED', incomingState: 'OPEN', action: 'opened' })).toBe(true);
    expect(l.isStaleEvent({ existingState: 'CLOSED', incomingState: 'OPEN', action: 'reopened' })).toBe(false);
    expect(l.derivePrState({ state: 'closed', merged: true })).toBe('MERGED');
    expect(l.derivePrState({ state: 'closed', merged: false })).toBe('CLOSED');
  });
});
