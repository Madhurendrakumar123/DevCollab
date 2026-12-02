// Pure rules for linking pull requests to issues and moving issues along. No I/O here so it is easy to test.

// "DEV-12" anywhere in a branch name or title. Case-insensitive because branches are usually lowercase
// (feat/dev-12-add-login). A key only counts if a project with that key exists in the organization.
const KEY_RE = /\b([a-z][a-z0-9]{1,5})-(\d+)\b/gi;
// "closes DEV-12", "Fixes: dev-3", "resolved DEV-7" - the only places we trust in a PR body.
const CLOSING_RE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+([a-z][a-z0-9]{1,5})-(\d+)\b/gi;

function collect(re, text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(re)) {
    const key = m[1].toUpperCase();
    const number = Number(m[2]);
    const id = `${key}-${number}`;
    if (!seen.has(id)) { seen.add(id); out.push({ key, number }); }
  }
  return out;
}
const extractKeys = (text) => collect(KEY_RE, text);
const extractClosingKeys = (text) => collect(CLOSING_RE, text);

// Branch first (strongest signal), then title, then explicit closing keywords in the body.
function candidateKeys({ branch, title, body }) {
  const all = [...extractKeys(branch), ...extractKeys(title), ...extractClosingKeys(body)];
  const seen = new Set();
  return all.filter((c) => { const id = `${c.key}-${c.number}`; if (seen.has(id)) return false; seen.add(id); return true; });
}

const derivePrState = (pr) => (pr.merged || pr.merged_at ? 'MERGED' : pr.state === 'closed' ? 'CLOSED' : 'OPEN');

/**
 * Which column should the linked issue move to? null = leave it alone.
 * Only reacts to lifecycle actions: a later "synchronize" (new commits) must never undo a manual move.
 * It never pulls an issue out of DONE (except merge -> DONE).
 */
function decideTransition({ action, state, draft, issueStatus, otherOpenPrs = 0 }) {
  if (action === 'closed' && state === 'MERGED') return issueStatus !== 'DONE' ? 'DONE' : null;
  if (action === 'closed') return issueStatus === 'IN_REVIEW' && otherOpenPrs === 0 ? 'IN_PROGRESS' : null;
  if (action === 'converted_to_draft') return issueStatus === 'IN_REVIEW' && otherOpenPrs === 0 ? 'IN_PROGRESS' : null;
  if (action === 'opened' || action === 'reopened' || action === 'ready_for_review') {
    if (draft) return issueStatus === 'TODO' ? 'IN_PROGRESS' : null;
    return issueStatus === 'TODO' || issueStatus === 'IN_PROGRESS' ? 'IN_REVIEW' : null;
  }
  return null;
}

// Webhooks can arrive out of order. A late "opened" must not resurrect a PR we already saw closed/merged.
const isStaleEvent = ({ existingState, incomingState, action }) =>
  Boolean(existingState) && existingState !== 'OPEN' && incomingState === 'OPEN' && action !== 'reopened';


const parseGithubDate = (v) => { if (typeof v !== 'string') return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };

/**
 * Out-of-order protection for pull_request deliveries (GitHub does not guarantee ordering).
 *  1. MERGED is terminal: a merged PR can never go back to OPEN/CLOSED.
 *  2. If both sides carry GitHub's pull_request.updated_at, an event older than what we already stored is stale
 *     (this catches e.g. "closed" arriving after a later "reopened", which the state-only rule cannot).
 *  3. Otherwise fall back to the state-only rule (rows/payloads without a timestamp).
 * Equal timestamps are applied (a redelivery of the same event is idempotent). updated_at has 1s resolution, so two
 * conflicting events inside the same second are resolved by arrival order - a documented limitation.
 */
function assessOrder({ existing, incomingState, incomingUpdatedAt, action }) {
  if (!existing) return { stale: false };
  if (existing.state === 'MERGED' && incomingState !== 'MERGED') return { stale: true, reason: 'pull request already merged' };
  if (incomingUpdatedAt && existing.githubUpdatedAt && incomingUpdatedAt.getTime() < new Date(existing.githubUpdatedAt).getTime()) return { stale: true, reason: 'older than stored state' };
  if (!(incomingUpdatedAt && existing.githubUpdatedAt) && isStaleEvent({ existingState: existing.state, incomingState, action })) return { stale: true, reason: 'state regression' };
  return { stale: false };
}

// A PR that becomes linked to an issue while OPEN (e.g. the title was edited to add "DEV-4") is treated like it was
// just opened, so the issue does not stay in Todo.
const effectiveAction = ({ action, state, newlyLinked }) =>
  (newlyLinked && state === 'OPEN' && !['opened', 'reopened', 'ready_for_review', 'converted_to_draft'].includes(action) ? 'opened' : action);

// Commits from a push payload -> validated rows. GitHub lists at most 20 commits per push.
const SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function normalizeCommits(commits, now = new Date()) {
  const out = []; const seen = new Set();
  for (const c of Array.isArray(commits) ? commits.slice(0, 100) : []) {
    const sha = String(c?.id ?? c?.sha ?? '').toLowerCase();
    if (!SHA_RE.test(sha) || seen.has(sha)) continue;
    seen.add(sha);
    out.push({
      sha, message: String(c.message ?? '').slice(0, 2000),
      authorLogin: typeof c.author?.username === 'string' ? c.author.username : null,
      authorName: typeof c.author?.name === 'string' ? c.author.name.slice(0, 200) : null,
      committedAt: parseGithubDate(c.timestamp) ?? now,
      url: typeof c.url === 'string' && c.url.startsWith('https://') ? c.url : '',
    });
  }
  return out;
}

module.exports = { extractKeys, extractClosingKeys, candidateKeys, derivePrState, decideTransition, isStaleEvent, parseGithubDate, assessOrder, effectiveAction, normalizeCommits };
