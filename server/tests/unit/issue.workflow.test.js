const w = require('../../src/modules/issues/issue.workflow');

describe('status transitions', () => {
  test('same status is always allowed (plain reorder)', () => {
    for (const s of w.STATUSES) expect(w.canTransition(s, s)).toBe(true);
  });
  test('DONE cannot jump straight to IN_REVIEW but can be reopened', () => {
    expect(w.canTransition('DONE', 'IN_REVIEW')).toBe(false);
    expect(w.canTransition('DONE', 'TODO')).toBe(true);
    expect(w.canTransition('DONE', 'IN_PROGRESS')).toBe(true);
  });
  test('every other pair is allowed', () => {
    const blocked = [];
    for (const a of w.STATUSES) for (const b of w.STATUSES) if (!w.canTransition(a, b)) blocked.push(`${a}>${b}`);
    expect(blocked).toEqual(['DONE>IN_REVIEW']);
  });
  test('assertTransition throws a 409 with details', () => {
    expect(() => w.assertTransition('DONE', 'IN_REVIEW')).toThrow('Cannot move an issue from DONE to IN_REVIEW');
    try { w.assertTransition('DONE', 'IN_REVIEW'); } catch (e) { expect(e.status).toBe(409); expect(e.code).toBe('INVALID_STATUS_TRANSITION'); expect(e.details.allowed).toEqual(['TODO', 'IN_PROGRESS']); }
    expect(() => w.assertTransition('TODO', 'DONE')).not.toThrow();
  });
});

describe('kanban positions', () => {
  test('nextPosition appends after the current max, or starts at 1', () => {
    expect(w.nextPosition(null)).toBe(1);
    expect(w.nextPosition(4.5)).toBe(5.5);
  });
  test('collides detects equal or nearly equal positions', () => {
    expect(w.collides(2, [1, 3])).toBe(false);
    expect(w.collides(2, [1, 2])).toBe(true);
    expect(w.collides(2, [2 + 1e-9])).toBe(true);
    expect(w.collides(2, [])).toBe(false);
  });
  test('rebalancePlan renumbers 1..n in given order and skips cards already in place', () => {
    const cards = [{ id: 'a', position: 1 }, { id: 'b', position: 1.0000001 }, { id: 'c', position: 1.0000002 }];
    expect(w.rebalancePlan(cards)).toEqual([{ id: 'b', position: 2 }, { id: 'c', position: 3 }]);
    expect(w.rebalancePlan([])).toEqual([]);
  });
});
