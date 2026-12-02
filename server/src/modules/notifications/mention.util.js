// Mention syntax (unchanged from the original comments module): @[userId]
// Only ids are trusted. Display names are always resolved server-side from the database.
const MENTION_RE = /@\[([a-z0-9]+)\]/gi;
const MAX_MENTIONS = 20; // bounds notification fan-out per comment

const extractMentionIds = (text) => [...new Set([...String(text || '').matchAll(MENTION_RE)].map((m) => m[1]))];

// Replace @[id] with @Name for plain-text surfaces (emails). Unknown ids become "@someone".
const renderMentions = (text, namesById = {}) =>
  String(text || '').replace(MENTION_RE, (_, id) => `@${namesById[id] || 'someone'}`);

module.exports = { MENTION_RE, MAX_MENTIONS, extractMentionIds, renderMentions };
