// Pure rules for issue status changes and kanban ordering. No I/O, so they are easy to unit test.
const AppError = require('../../shared/errors/AppError');

const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

// Allowed manual transitions. Everything is allowed except: a DONE issue cannot jump straight to
// IN_REVIEW (a reopened issue must go back to TODO or IN_PROGRESS first - review needs new work).
// Same-status "transitions" are always allowed (they are plain reorders).
// GitHub-driven moves (pullRequest.service) bypass this on purpose: a merged PR may finish any issue.
const TRANSITIONS = {
  TODO: ['IN_PROGRESS', 'IN_REVIEW', 'DONE'],
  IN_PROGRESS: ['TODO', 'IN_REVIEW', 'DONE'],
  IN_REVIEW: ['TODO', 'IN_PROGRESS', 'DONE'],
  DONE: ['TODO', 'IN_PROGRESS'],
};

const canTransition = (from, to) => from === to || (TRANSITIONS[from] || []).includes(to);

function assertTransition(from, to) {
  if (canTransition(from, to)) return;
  throw new AppError(409, `Cannot move an issue from ${from} to ${to}`, 'INVALID_STATUS_TRANSITION', { from, to, allowed: TRANSITIONS[from] || [] });
}

// ---- Kanban ordering (fractional indexing, see client kanbanUtils.computePosition) ----
const POSITION_STEP = 1;
const MIN_GAP = 1e-6; // closer than this -> renumber the column before doubles run out of precision
const POSITION_LIMIT = 1e9;

const nextPosition = (maxPosition) => (maxPosition ?? 0) + POSITION_STEP;

/** True when `position` is (almost) equal to another card's position in the same column. */
const collides = (position, others, gap = MIN_GAP) => others.some((p) => Math.abs(p - position) < gap);

/**
 * Given a column's cards ordered by (position, id), returns the renumbering {id -> 1..n}
 * restricted to the cards whose position actually changes.
 */
function rebalancePlan(cards) {
  const plan = [];
  cards.forEach((c, i) => { const p = (i + 1) * POSITION_STEP; if (c.position !== p) plan.push({ id: c.id, position: p }); });
  return plan;
}

module.exports = { STATUSES, TRANSITIONS, canTransition, assertTransition, POSITION_STEP, MIN_GAP, POSITION_LIMIT, nextPosition, collides, rebalancePlan };
