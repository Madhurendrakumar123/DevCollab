// Builds and enqueues the email for a persisted notification. Delivery + retries are handled by the EXISTING email
// queue (infrastructure/queue/email.queue.js: 3 attempts, exponential backoff) and worker (jobs/email.worker.js);
// there is no second queue. This function never throws: an email problem must not break the originating operation.
const env = require('../../config/env');
const logger = require('../../config/logger');
const { sendEmail } = require('../../infrastructure/queue/email.queue');
const { TYPES } = require('./notification.types');

const oneLine = (s, max = 140) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max); // also blocks header injection

function link(n) {
  const p = n.payload || {};
  return n.organizationId && p.issueId ? `${env.CLIENT_URL}/o/${n.organizationId}/issues/${p.issueId}` : env.CLIENT_URL;
}

function build(n) {
  const p = n.payload || {};
  const title = oneLine(p.title) || 'an issue';
  const key = p.key ? `${oneLine(p.key, 30)} ` : '';
  const who = oneLine(p.byName, 60) || 'Someone';
  const excerpt = p.excerpt ? `\n\n"${oneLine(p.excerpt, 280)}"` : '';
  switch (n.type) {
    case TYPES.MENTION: return { subject: `${who} mentioned you on ${key}${title}`, body: `${who} mentioned you in a comment on ${key}${title}.${excerpt}` };
    case TYPES.COMMENT: return { subject: `New comment on ${key}${title}`, body: `${who} commented on ${key}${title}.${excerpt}` };
    case TYPES.ISSUE_ASSIGNED: return { subject: `You were assigned ${key}${title}`, body: `You were assigned ${key}${title}.` };
    case TYPES.PR_MERGED: return { subject: `Pull request merged for ${key}${title}`, body: `A pull request linked to ${key}${title} was merged.` };
    default: return { subject: 'New DevCollab notification', body: 'You have a new notification.' };
  }
}

// Returns true when handed to the queue, false when skipped or failed.
async function sendNotificationEmail(user, n) {
  try {
    if (!user?.email || !user.emailVerified) return false; // never mail unverified addresses
    const { subject, body } = build(n);
    await sendEmail({ to: user.email, subject, text: `${body}\n\nOpen it: ${link(n)}\n\nYou can change what you receive in your DevCollab notification settings.` });
    return true;
  } catch (err) {
    logger.error({ err: err.message, notificationId: n?.id, type: n?.type }, 'notification email failed to enqueue');
    return false;
  }
}

module.exports = { sendNotificationEmail, build, link };
