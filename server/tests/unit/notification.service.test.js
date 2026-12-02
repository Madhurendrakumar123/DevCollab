jest.mock('../../src/modules/notifications/notification.repository', () => ({
  create: jest.fn(), list: jest.fn(), unreadCount: jest.fn(), markRead: jest.fn(), markUnread: jest.fn(), markAllRead: jest.fn(),
  exists: jest.fn(), remove: jest.fn(), createIfAbsent: jest.fn(), listPreferences: jest.fn(), getPreference: jest.fn(), upsertPreferences: jest.fn(),
  issueContext: jest.fn(), isMember: jest.fn(), recipient: jest.fn(),
}));
jest.mock('../../src/infrastructure/queue/email.queue', () => ({ sendEmail: jest.fn() }));
jest.mock('../../src/config/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }));
jest.mock('../../src/config/env', () => ({ CLIENT_URL: 'http://app.test' }));

const repo = require('../../src/modules/notifications/notification.repository');
const { sendEmail } = require('../../src/infrastructure/queue/email.queue');
const events = require('../../src/modules/notifications/notification.events');
const service = require('../../src/modules/notifications/notification.service');

const USER = { id: 'u1', email: 'u1@x.dev', name: 'U One', emailVerified: true };
beforeEach(() => {
  Object.values(repo).forEach((f) => f.mockReset());
  sendEmail.mockReset();
  events.removeAllListeners();
  repo.isMember.mockResolvedValue(true);
  repo.getPreference.mockResolvedValue(null);
  repo.recipient.mockResolvedValue(USER);
  repo.create.mockImplementation(async (d) => ({ id: 'n1', ...d }));
  sendEmail.mockResolvedValue(undefined);
});

test('stores a notification with org + dedupe key and emits "created" (persistence separate from realtime)', async () => {
  const seen = [];
  events.on('created', (n) => seen.push(n.id));
  const n = await service.notify('u1', 'MENTION', { issueId: 'i1', commentId: 'c1', title: 'T' }, { organizationId: 'o1' });
  expect(n.id).toBe('n1');
  expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', type: 'MENTION', organizationId: 'o1', dedupeKey: 'MENTION:c1' }));
  expect(seen).toEqual(['n1']);
});

test('legacy 3-arg call (issue service) resolves org from the issue and fills key/title', async () => {
  repo.issueContext.mockResolvedValue({ id: 'i1', organizationId: 'o9', title: 'Real title', number: 7, project: { key: 'DEV' } });
  const n = await service.notify('u1', 'ISSUE_ASSIGNED', { issueId: 'i1' });
  expect(repo.isMember).toHaveBeenCalledWith('o9', 'u1');
  expect(n.organizationId).toBe('o9');
  expect(n.payload).toEqual({ issueId: 'i1', key: 'DEV-7', title: 'Real title' });
});

test('repeated event => no second notification and no second email', async () => {
  repo.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
  const n = await service.notify('u1', 'MENTION', { issueId: 'i1', commentId: 'c1' }, { organizationId: 'o1' });
  expect(n).toBeNull();
  expect(sendEmail).not.toHaveBeenCalled();
});

test('dedupe key derivation', () => {
  const t = 1_700_000_000_000;
  expect(service.deriveDedupeKey('COMMENT', { commentId: 'c1' }, t)).toBe('COMMENT:c1');
  expect(service.deriveDedupeKey('ISSUE_ASSIGNED', { issueId: 'i1' }, t)).toBe(service.deriveDedupeKey('ISSUE_ASSIGNED', { issueId: 'i1' }, t + 60_000));
  expect(service.deriveDedupeKey('ISSUE_ASSIGNED', { issueId: 'i1' }, t)).not.toBe(service.deriveDedupeKey('ISSUE_ASSIGNED', { issueId: 'i1' }, t + 3_600_000));
  expect(service.deriveDedupeKey('PR_MERGED', { issueId: 'i1', prNumber: 4 })).toBe('PR_MERGED:i1:4');
  expect(service.deriveDedupeKey('MENTION', { eventId: 'e1' })).toBe('MENTION:e1');
  expect(service.deriveDedupeKey('OTHER', {})).toBeNull();
});

test('tenant guard: non-members of the event org are never notified', async () => {
  repo.isMember.mockResolvedValue(false);
  expect(await service.notify('u1', 'MENTION', { issueId: 'i1', commentId: 'c1' }, { organizationId: 'o1' })).toBeNull();
  expect(repo.create).not.toHaveBeenCalled();
});

test('unknown issue => skipped', async () => {
  repo.issueContext.mockResolvedValue(null);
  expect(await service.notify('u1', 'ISSUE_ASSIGNED', { issueId: 'gone' })).toBeNull();
  expect(repo.create).not.toHaveBeenCalled();
});

test('email defaults: MENTION emails (link to the issue), COMMENT does not', async () => {
  await service.notify('u1', 'MENTION', { issueId: 'i1', commentId: 'c1', title: 'Fix\nbug', byName: 'Dev' }, { organizationId: 'o1' });
  expect(sendEmail).toHaveBeenCalledTimes(1);
  const mail = sendEmail.mock.calls[0][0];
  expect(mail.to).toBe('u1@x.dev');
  expect(mail.subject).toBe('Dev mentioned you on Fix bug'); // newline collapsed: no header injection
  expect(mail.text).toContain('http://app.test/o/o1/issues/i1');
  sendEmail.mockReset();
  await service.notify('u1', 'COMMENT', { issueId: 'i1', commentId: 'c2' }, { organizationId: 'o1' });
  expect(sendEmail).not.toHaveBeenCalled();
});

test('preferences: email opt-in for COMMENT, opt-out for MENTION', async () => {
  repo.getPreference.mockResolvedValue({ inApp: true, email: true });
  await service.notify('u1', 'COMMENT', { issueId: 'i1', commentId: 'c3' }, { organizationId: 'o1' });
  expect(sendEmail).toHaveBeenCalledTimes(1);
  sendEmail.mockReset();
  repo.getPreference.mockResolvedValue({ inApp: true, email: false });
  await service.notify('u1', 'MENTION', { issueId: 'i1', commentId: 'c4' }, { organizationId: 'o1' });
  expect(sendEmail).not.toHaveBeenCalled();
});

test('preferences: everything off => nothing stored; email-only => stored already read', async () => {
  repo.getPreference.mockResolvedValue({ inApp: false, email: false });
  expect(await service.notify('u1', 'MENTION', { commentId: 'c5' }, { organizationId: 'o1' })).toBeNull();
  expect(repo.create).not.toHaveBeenCalled();
  repo.getPreference.mockResolvedValue({ inApp: false, email: true });
  const n = await service.notify('u1', 'MENTION', { commentId: 'c6' }, { organizationId: 'o1' });
  expect(n.readAt instanceof Date).toBe(true);
  expect(sendEmail).toHaveBeenCalledTimes(1);
});

test('email failure never breaks the caller; the notification is still stored', async () => {
  sendEmail.mockRejectedValue(new Error('redis down'));
  const n = await service.notify('u1', 'MENTION', { commentId: 'c7' }, { organizationId: 'o1' });
  expect(n.id).toBe('n1');
});

test('database failure never breaks the caller either', async () => {
  repo.create.mockRejectedValue(new Error('db down'));
  expect(await service.notify('u1', 'MENTION', { commentId: 'c8' }, { organizationId: 'o1' })).toBeNull();
});

test('a throwing realtime listener does not affect persistence or email', async () => {
  events.on('created', () => { throw new Error('socket boom'); });
  const n = await service.notify('u1', 'MENTION', { commentId: 'c9' }, { organizationId: 'o1' });
  expect(n.id).toBe('n1');
  expect(sendEmail).toHaveBeenCalledTimes(1);
});

test('unverified addresses are never emailed', async () => {
  repo.recipient.mockResolvedValue({ ...USER, emailVerified: false });
  const n = await service.notify('u1', 'MENTION', { commentId: 'c10' }, { organizationId: 'o1' });
  expect(n.id).toBe('n1');
  expect(sendEmail).not.toHaveBeenCalled();
});

test('read/unread are scoped to the caller; other users\' ids give 404', async () => {
  repo.markRead.mockResolvedValue({ count: 0 });
  repo.markUnread.mockResolvedValue({ count: 0 });
  repo.remove.mockResolvedValue({ count: 0 });
  repo.exists.mockResolvedValue(0);
  await expect(service.markRead('u1', 'someone-elses')).rejects.toMatchObject({ status: 404 });
  expect(repo.markRead).toHaveBeenCalledWith('u1', 'someone-elses');
  await expect(service.markUnread('u1', 'someone-elses')).rejects.toMatchObject({ status: 404 });
  await expect(service.remove('u1', 'someone-elses')).rejects.toMatchObject({ status: 404 });
});
test('markRead is idempotent for an already-read own notification', async () => {
  repo.markRead.mockResolvedValue({ count: 0 });
  repo.exists.mockResolvedValue(1);
  await service.markRead('u1', 'n1');
});
test('markAllRead reports how many were updated', async () => {
  repo.markAllRead.mockResolvedValue({ count: 3 });
  expect(await service.markAllRead('u1')).toEqual({ updated: 3 });
});

test('getPreferences merges stored rows over defaults for every type', async () => {
  repo.listPreferences.mockResolvedValue([{ type: 'COMMENT', inApp: false, email: true }]);
  const p = await service.getPreferences('u1');
  expect(p.find((x) => x.type === 'COMMENT')).toEqual({ type: 'COMMENT', inApp: false, email: true });
  expect(p.find((x) => x.type === 'MENTION')).toEqual({ type: 'MENTION', inApp: true, email: true });
  expect(p).toHaveLength(4);
});
test('updatePreferences upserts only the supplied flags', async () => {
  repo.upsertPreferences.mockResolvedValue([]);
  repo.listPreferences.mockResolvedValue([]);
  await service.updatePreferences('u1', [{ type: 'COMMENT', email: true }]);
  expect(repo.upsertPreferences).toHaveBeenCalledWith('u1', [{ type: 'COMMENT', email: true }]);
});

// ---- transaction mode (Part 8 integration) -------------------------------------------------------------------------
const TX = { tag: 'prisma-tx-client' };

test('tx mode: every DB read/write goes through the supplied transaction client', async () => {
  repo.issueContext.mockResolvedValue({ id: 'i1', organizationId: 'o1', title: 'T', number: 3, project: { key: 'DEV' } });
  repo.createIfAbsent.mockImplementation(async (d) => ({ id: 'n1', ...d }));
  const n = await service.notify('u1', 'ISSUE_ASSIGNED', { issueId: 'i1' }, { tx: TX });
  expect(n.id).toBe('n1');
  expect(repo.issueContext).toHaveBeenCalledWith('i1', TX);   // an issue created inside the same tx is only visible via tx
  expect(repo.isMember).toHaveBeenCalledWith('o1', 'u1', TX);
  expect(repo.getPreference).toHaveBeenCalledWith('u1', 'ISSUE_ASSIGNED', TX);
  expect(repo.createIfAbsent).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', organizationId: 'o1' }), TX);
  expect(repo.create).not.toHaveBeenCalled();
});

test('tx mode: no email and no realtime event before commit', async () => {
  const seen = [];
  events.on('created', (x) => seen.push(x.id));
  repo.createIfAbsent.mockImplementation(async (d) => ({ id: 'n1', ...d }));
  await service.notify('u1', 'MENTION', { commentId: 'c1' }, { organizationId: 'o1', tx: TX });
  expect(sendEmail).not.toHaveBeenCalled();
  expect(repo.recipient).not.toHaveBeenCalled();
  expect(seen).toEqual([]);
});

test('tx mode: a duplicate resolves to null without throwing (ON CONFLICT DO NOTHING, no aborted tx)', async () => {
  repo.createIfAbsent.mockResolvedValue(null);
  expect(await service.notify('u1', 'MENTION', { commentId: 'c1' }, { organizationId: 'o1', tx: TX })).toBeNull();
});

test('tx mode: without a dedupe key it uses a plain create on the tx client', async () => {
  repo.create.mockImplementation(async (d) => ({ id: 'n2', ...d }));
  const n = await service.notify('u1', 'OTHER_TYPE', { x: 1 }, { organizationId: 'o1', tx: TX });
  expect(n.id).toBe('n2');
  expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ dedupeKey: null }), TX);
  expect(repo.createIfAbsent).not.toHaveBeenCalled();
});

test('tx mode: skips (non-member, muted) still resolve to null', async () => {
  repo.isMember.mockResolvedValue(false);
  expect(await service.notify('u1', 'MENTION', { commentId: 'c1' }, { organizationId: 'o1', tx: TX })).toBeNull();
  repo.isMember.mockResolvedValue(true);
  repo.getPreference.mockResolvedValue({ inApp: false, email: false });
  expect(await service.notify('u1', 'MENTION', { commentId: 'c2' }, { organizationId: 'o1', tx: TX })).toBeNull();
  expect(repo.createIfAbsent).not.toHaveBeenCalled();
});

test('tx mode: a real database error is rethrown so the caller\'s transaction rolls back', async () => {
  repo.createIfAbsent.mockRejectedValue(new Error('db down'));
  await expect(service.notify('u1', 'MENTION', { commentId: 'c3' }, { organizationId: 'o1', tx: TX })).rejects.toMatchObject({ message: 'db down' });
});

test('non-tx calls never pass a client argument (existing callers unchanged)', async () => {
  await service.notify('u1', 'MENTION', { commentId: 'c4' }, { organizationId: 'o1' });
  expect(repo.isMember).toHaveBeenCalledWith('o1', 'u1');
  expect(repo.getPreference).toHaveBeenCalledWith('u1', 'MENTION');
  expect(repo.create).toHaveBeenCalledTimes(1);
  expect(repo.createIfAbsent).not.toHaveBeenCalled();
});

test('dispatch (post-commit): emits the event and emails according to preferences; never throws', async () => {
  const seen = [];
  events.on('created', (x) => seen.push(x.id));
  const stored = { id: 'n9', userId: 'u1', type: 'MENTION', organizationId: 'o1', payload: { issueId: 'i1', title: 'T' } };
  await service.dispatch(stored);
  expect(seen).toEqual(['n9']);
  expect(sendEmail).toHaveBeenCalledTimes(1);

  sendEmail.mockReset();
  repo.getPreference.mockResolvedValue({ inApp: true, email: false });
  await service.dispatch(stored);
  expect(sendEmail).not.toHaveBeenCalled();

  repo.getPreference.mockRejectedValue(new Error('db down'));
  await service.dispatch(stored); // swallowed
});
