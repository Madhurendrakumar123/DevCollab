const repo = require('./notification.repository');
const events = require('./notification.events');
const AppError = require('../../shared/errors/AppError');
const logger = require('../../config/logger');
const { sendNotificationEmail } = require('./notification.email');
const { TYPES, TYPE_LIST, defaultsFor } = require('./notification.types');

const BUCKET_MS = 10 * 60_000;

// Identity of the underlying event. Same key + same user => same notification, ever.
function deriveDedupeKey(type, payload = {}, now = Date.now()) {
  if (payload.eventId) return `${type}:${payload.eventId}`;
  if (payload.commentId) return `${type}:${payload.commentId}`;
  // Assignment callers pass no event id: collapse repeats for the same issue inside a 10-minute window
  // (double submits, retried requests) while still allowing a genuine re-assignment later.
  if (type === TYPES.ISSUE_ASSIGNED && payload.issueId) return `${type}:${payload.issueId}:${Math.floor(now / BUCKET_MS)}`;
  if (type === TYPES.PR_MERGED && payload.issueId && payload.prNumber) return `${type}:${payload.issueId}:${payload.prNumber}`;
  return null; // no stable identity -> no dedupe
}

async function effectivePreference(userId, type, db = []) {
  const row = await repo.getPreference(userId, type, ...db);
  const d = defaultsFor(type);
  return { inApp: row?.inApp ?? d.inApp, email: row?.email ?? d.email };
}

// Emit for realtime subscribers, then email. Shared by notify() and dispatch(); never throws.
async function afterPersist(notification, pref) {
  try { events.emit('created', notification); } catch (err) { logger.warn({ err: err.message }, 'notification listener failed'); }
  if (pref.email) {
    const user = await repo.recipient(notification.userId);
    await sendNotificationEmail(user, notification); // never throws
  }
}

const service = {
  deriveDedupeKey,

  /**
   * Persist an in-app notification, then hand off email (and the 'created' event for realtime).
   * Signature is backward compatible: notify(userId, type, payload). Optional 4th arg { organizationId, dedupeKey, tx }.
   * Best effort by design: never throws, so notification trouble cannot fail issue/comment operations.
   * Resolves to the stored notification, or null if skipped (duplicate, muted, not an org member, error).
   *
   * Transaction mode (opts.tx = Prisma transaction client): every read/write uses that client, so the notification
   * commits or rolls back together with the caller's data, and rows created earlier in the same transaction are visible.
   * Nothing is emailed or emitted — the commit has not happened yet. After the transaction commits, call
   * dispatch(notification) (e.g. from the outbox worker) to run those side effects. Skips still resolve to null; a
   * genuine database error is rethrown, because it has already aborted the caller's transaction.
   */
  async notify(userId, type, payload = {}, opts = {}) {
    const { tx } = opts;
    const db = tx ? [tx] : []; // appended only when present, so non-transactional repo calls are unchanged
    try {
      let organizationId = opts.organizationId ?? null;
      let ctx = null;
      if (!organizationId && payload.issueId) {
        ctx = await repo.issueContext(payload.issueId, ...db);
        if (!ctx) return null; // issue gone -> nothing to notify about
        organizationId = ctx.organizationId;
      }
      // Tenant guard: never notify someone who is not a member of the event's organization.
      if (organizationId && !(await repo.isMember(organizationId, userId, ...db))) return null;

      const pref = await effectivePreference(userId, type, db);
      if (!pref.inApp && !pref.email) return null;

      const enriched = { ...payload };
      if (ctx && !enriched.key && ctx.project?.key) enriched.key = `${ctx.project.key}-${ctx.number}`;
      if (ctx && !enriched.title) enriched.title = ctx.title;

      const dedupeKey = opts.dedupeKey ?? deriveDedupeKey(type, payload);
      // Email-only preference: still stored (it is the dedupe record) but created as already-read.
      const data = { userId, type, payload: enriched, organizationId, dedupeKey, ...(pref.inApp ? {} : { readAt: new Date() }) };

      if (tx) {
        // A unique-violation would abort the caller's transaction, so use insert-if-absent when there is a key.
        return dedupeKey ? await repo.createIfAbsent(data, tx) : await repo.create(data, tx);
      }

      let notification;
      try {
        notification = await repo.create(data);
      } catch (e) {
        if (e.code === 'P2002') return null; // repeated event: already notified
        throw e;
      }
      await afterPersist(notification, pref);
      return notification;
    } catch (err) {
      if (tx) throw err; // the caller's transaction is already poisoned; let it roll back
      logger.error({ err: err.message, userId, type }, 'notify failed');
      return null;
    }
  },

  /**
   * Side effects of a stored notification: the 'created' event (realtime subscribers) and the email.
   * Call it only AFTER the transaction that stored the notification has committed. Never throws.
   * Delivery is at-least-once if the caller retries it; nothing records that an email was already sent.
   */
  async dispatch(notification) {
    try { await afterPersist(notification, await effectivePreference(notification.userId, notification.type)); }
    catch (err) { logger.error({ err: err.message, notificationId: notification?.id }, 'notification dispatch failed'); }
  },

  async list(userId, { skip = 0, take = 20, unread = false } = {}) { return repo.list(userId, { skip, take, unread }); },
  unreadCount: (userId) => repo.unreadCount(userId),

  async markRead(userId, id) {
    const r = await repo.markRead(userId, id);
    if (!r.count && !(await repo.exists(userId, id))) throw AppError.notFound('Notification not found'); // 404 also for other users' ids
  },
  async markUnread(userId, id) {
    const r = await repo.markUnread(userId, id);
    if (!r.count && !(await repo.exists(userId, id))) throw AppError.notFound('Notification not found');
  },
  async markAllRead(userId) { const r = await repo.markAllRead(userId); return { updated: r.count }; },
  async remove(userId, id) {
    const r = await repo.remove(userId, id);
    if (!r.count) throw AppError.notFound('Notification not found');
  },

  async getPreferences(userId) {
    const rows = await repo.listPreferences(userId);
    const byType = Object.fromEntries(rows.map((r) => [r.type, r]));
    return TYPE_LIST.map((type) => ({ type, inApp: byType[type]?.inApp ?? defaultsFor(type).inApp, email: byType[type]?.email ?? defaultsFor(type).email }));
  },
  async updatePreferences(userId, items) {
    await repo.upsertPreferences(userId, items.map(({ type, inApp, email }) => ({ type, ...(inApp !== undefined && { inApp }), ...(email !== undefined && { email }) })));
    return this.getPreferences(userId);
  },
};

module.exports = service;
