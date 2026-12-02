// Single source of truth for notification types and their default channel preferences.
// Types already produced elsewhere: ISSUE_ASSIGNED (issues), PR_MERGED (pullRequests), MENTION / COMMENT (comments).
const TYPES = Object.freeze({
  MENTION: 'MENTION',
  COMMENT: 'COMMENT',
  ISSUE_ASSIGNED: 'ISSUE_ASSIGNED',
  PR_MERGED: 'PR_MERGED',
});

// Direct, actionable events email by default; chatty ones are in-app only until the user opts in.
const DEFAULT_PREFERENCES = Object.freeze({
  MENTION: { inApp: true, email: true },
  ISSUE_ASSIGNED: { inApp: true, email: true },
  COMMENT: { inApp: true, email: false },
  PR_MERGED: { inApp: true, email: false },
});
const FALLBACK = Object.freeze({ inApp: true, email: false }); // unknown / future types

const defaultsFor = (type) => ({ ...(DEFAULT_PREFERENCES[type] || FALLBACK) });

module.exports = { TYPES, TYPE_LIST: Object.keys(TYPES), DEFAULT_PREFERENCES, defaultsFor };
