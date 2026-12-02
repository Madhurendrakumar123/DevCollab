const repo = require('./comment.repository');
const AppError = require('../../shared/errors/AppError');
const activity = require('../activity/activity.service');
const notifications = require('../notifications/notification.service');
const { TYPES } = require('../notifications/notification.types');
const { extractMentionIds, renderMentions, MAX_MENTIONS } = require('../notifications/mention.util');
const { atLeast } = require('../../shared/constants/roles');
const EV = require('../../infrastructure/sockets/socketEvents');
const logger = require('../../config/logger');

// Realtime is published through the transactional outbox (OutboxEvent), not emitted directly from the request.
// type = the existing socket event name; payload carries the org so the outbox worker can route it to the org room,
// plus the same { issueId, comment } body the direct emit used to send. JSON round-trip: Dates -> ISO strings.
const commentCreatedEvent = (organizationId, issueId) => (comment) => ({
  type: EV.COMMENT_CREATED,
  payload: JSON.parse(JSON.stringify({ organizationId, issueId, comment })),
});

async function loadIssue(orgId, issueId) {
  const issue = await repo.issueInOrg(orgId, issueId);
  if (!issue) throw AppError.notFound('Issue not found');
  return issue;
}

// Validates that every mentioned id is a member of the organization. Returns { ids, names } of the valid ones.
async function resolveMentions(orgId, ids) {
  if (!ids.length) return { ids: [], names: {} };
  if (ids.length > MAX_MENTIONS) throw AppError.badRequest(`A comment can mention at most ${MAX_MENTIONS} people`);
  const members = await repo.membersByIds(orgId, ids);
  const known = new Set(members.map((m) => m.userId));
  const invalid = ids.filter((id) => !known.has(id));
  if (invalid.length) throw AppError.badRequest('Mentioned users must be members of this organization', { invalidMentionIds: invalid });
  return { ids, names: Object.fromEntries(members.map((m) => [m.userId, m.user?.name])) };
}

const excerptOf = (body, names) => renderMentions(body, names).replace(/\s+/g, ' ').trim().slice(0, 200);

// Notification failures are swallowed inside notifications.notify; this wrapper is a second safety net.
async function safely(fn) { try { await fn(); } catch (err) { logger.error({ err: err.message }, 'comment notification fan-out failed'); } }

function notifyMentions({ orgId, issue, comment, authorUser, userIds, names }) {
  return Promise.all(userIds.filter((id) => id !== authorUser.id).map((id) =>
    notifications.notify(id, TYPES.MENTION, {
      issueId: issue.id, commentId: comment.id, title: issue.title, by: authorUser.id, byName: comment.author?.name, excerpt: excerptOf(comment.body, names),
    }, { organizationId: orgId, dedupeKey: `${TYPES.MENTION}:${comment.id}` })));
}

module.exports = {
  async list(orgId, issueId, page) { await loadIssue(orgId, issueId); return repo.list(issueId, page); },

  async create(org, user, issueId, body) {
    const issue = await loadIssue(org.id, issueId);
    const { ids: mentionIds, names } = await resolveMentions(org.id, extractMentionIds(body)); // validate BEFORE writing anything
    const comment = await repo.createWithOutbox({ issueId, authorId: user.id, body }, commentCreatedEvent(org.id, issueId));
    await activity.record({ organizationId: org.id, actorId: user.id, entityType: 'ISSUE', entityId: issueId, action: 'COMMENTED' });

    await safely(async () => {
      await notifyMentions({ orgId: org.id, issue, comment, authorUser: user, userIds: mentionIds, names });
      // Assignee / reporter get a plain COMMENT notification unless they were already mentioned (one notification per person).
      const mentioned = new Set(mentionIds);
      const watchers = [...new Set([issue.assigneeId, issue.reporterId])].filter((id) => id && id !== user.id && !mentioned.has(id));
      await Promise.all(watchers.map((id) => notifications.notify(id, TYPES.COMMENT, {
        issueId, commentId: comment.id, title: issue.title, by: user.id, byName: comment.author?.name, excerpt: excerptOf(body, names),
      }, { organizationId: org.id, dedupeKey: `${TYPES.COMMENT}:${comment.id}` })));
    });

    return { ...comment, mentions: mentionIds };
  },

  async update(user, orgId, issueId, id, body) {
    const issue = await loadIssue(orgId, issueId);
    const c = await repo.find(issueId, id);
    if (!c) throw AppError.notFound('Comment not found');
    if (c.authorId !== user.id) throw AppError.forbidden('Only the author can edit a comment');

    // Only NEWLY added mentions are validated and notified, so editing an old comment that mentions someone who has
    // since left the organization is still possible. (Dedupe also guarantees nobody is notified twice for one comment.)
    const before = new Set(extractMentionIds(c.body));
    const all = extractMentionIds(body);
    const added = all.filter((m) => !before.has(m));
    const { names } = await resolveMentions(orgId, added);
    const updated = await repo.update(id, body);
    await safely(() => notifyMentions({ orgId, issue, comment: updated, authorUser: user, userIds: added, names }));
    return { ...updated, mentions: all };
  },

  async remove(user, role, orgId, issueId, id) {
    await loadIssue(orgId, issueId);
    const c = await repo.find(issueId, id);
    if (!c) throw AppError.notFound('Comment not found');
    if (c.authorId !== user.id && !atLeast(role, 'ADMIN')) throw AppError.forbidden();
    await repo.remove(id);
  },
};
