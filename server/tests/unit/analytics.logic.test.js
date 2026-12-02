const L = require('../../src/modules/analytics/analytics.logic');

test('zeroed fills missing keys and ignores unknown ones', () => {
  expect(L.zeroed(L.STATUSES, [{ status: 'DONE', _count: 3 }, { status: 'WEIRD', _count: 9 }], 'status')).toEqual({ TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 3 });
});
test('weekStart is Monday 00:00 UTC', () => {
  expect(L.weekStart(new Date('2026-12-01T15:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z'); // Tue -> Mon
  expect(L.weekStart(new Date('2026-12-06T23:59:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z'); // Sun
  expect(L.weekStart(new Date('2026-11-30T00:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z'); // Mon
});
test('weeklySeries buckets by week, oldest first, ignoring dates outside the window', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const { buckets } = L.weeklySeries(now, 3, ['2026-12-01T01:00:00Z', '2026-11-30T00:00:00Z', '2026-11-25T10:00:00Z', '2020-01-01T00:00:00Z', '2027-06-01T00:00:00Z'], ['2026-11-18T10:00:00Z']);
  expect(buckets.map((b) => b.weekStart)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30']);
  expect(buckets.map((b) => b.created)).toEqual([0, 1, 2]);
  expect(buckets.map((b) => b.completed)).toEqual([1, 0, 0]);
});
test('avgCycleDays averages completed issues and is null when none', () => {
  expect(L.avgCycleDays([])).toBeNull();
  expect(L.avgCycleDays([{ createdAt: '2026-11-01T00:00:00Z', completedAt: '2026-11-03T00:00:00Z' }, { createdAt: '2026-11-01T00:00:00Z', completedAt: '2026-11-02T00:00:00Z' }, { createdAt: '2026-11-01T00:00:00Z', completedAt: null }])).toBe(1.5);
});
test('pct rounds and guards divide-by-zero', () => {
  expect(L.pct(1, 3)).toBe(33); expect(L.pct(0, 0)).toBe(0);
});
