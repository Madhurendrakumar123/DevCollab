const { extractMentionIds, renderMentions, MAX_MENTIONS } = require('../../src/modules/notifications/mention.util');

test('extracts unique ids in the existing @[userId] format', () => {
  expect(extractMentionIds('hi @[ckabc123] and @[ckdef456], again @[ckabc123]')).toEqual(['ckabc123', 'ckdef456']);
});
test('ignores malformed mentions and empty input', () => {
  expect(extractMentionIds('@ckabc123 @[] @[bad id] @[a-b]')).toEqual([]);
  expect(extractMentionIds('')).toEqual([]);
  expect(extractMentionIds(undefined)).toEqual([]);
});
test('can be called repeatedly (global regex state does not leak)', () => {
  expect(extractMentionIds('@[a1]')).toEqual(['a1']);
  expect(extractMentionIds('@[a1]')).toEqual(['a1']);
});
test('renderMentions resolves names server-side and never leaks unknown ids', () => {
  expect(renderMentions('ping @[u1] and @[u2]', { u1: 'Dev Member' })).toBe('ping @Dev Member and @someone');
});
test('fan-out cap is defined', () => { expect(MAX_MENTIONS).toBe(20); });
