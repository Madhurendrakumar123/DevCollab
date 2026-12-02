jest.mock('../../src/modules/comments/comment.repository', () => ({
  issueInOrg: jest.fn(), list: jest.fn(), createWithOutbox: jest.fn(), find: jest.fn(), update: jest.fn(), remove: jest.fn(), membersByIds: jest.fn(),
}));
jest.mock('../../src/modules/notifications/notification.service', () => ({ notify: jest.fn() }));
jest.mock('../../src/modules/activity/activity.service', () => ({ record: jest.fn() }));
jest.mock('../../src/infrastructure/sockets/socket', () => ({ emitToOrg: jest.fn() }));
jest.mock('../../src/config/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }));

const repo = require('../../src/modules/comments/comment.repository');
const notifications = require('../../src/modules/notifications/notification.service');
const activity = require('../../src/modules/activity/activity.service');
const { emitToOrg } = require('../../src/infrastructure/sockets/socket');
const service = require('../../src/modules/comments/comment.service');

const ORG = { id: 'o1' };
const AUTHOR = { id: 'author' };
const ISSUE = { id: 'i1', assigneeId: 'assignee', reporterId: 'reporter', title: 'Bug' };
const types = () => notifications.notify.mock.calls.map((c) => `${c[0]}:${c[1]}`).sort();

beforeEach(() => {
  [repo, notifications, activity].forEach((m) => Object.values(m).forEach((f) => f.mockReset()));
  emitToOrg.mockReset();
  repo.issueInOrg.mockResolvedValue(ISSUE);
  repo.membersByIds.mockResolvedValue([]);
  repo.createWithOutbox.mockImplementation(async (d) => ({ id: 'c1', ...d, author: { id: d.authorId, name: 'Author' } }));
  notifications.notify.mockResolvedValue({});
});

test('issue must belong to the org (tenant isolation) for every operation', async () => {
  repo.issueInOrg.mockResolvedValue(null);
  await expect(service.list('o1', 'x')).rejects.toMatchObject({ status: 404 });
  await expect(service.create(ORG, AUTHOR, 'x', 'hi')).rejects.toMatchObject({ status: 404 });
  await expect(service.update(AUTHOR, 'o1', 'x', 'c', 'hi')).rejects.toMatchObject({ status: 404 });
  await expect(service.remove(AUTHOR, 'ADMIN', 'o1', 'x', 'c')).rejects.toMatchObject({ status: 404 });
  expect(repo.issueInOrg).toHaveBeenCalledWith('o1', 'x');
});

const members = (...ids) => repo.membersByIds.mockResolvedValue(ids.map((id) => ({ userId: id, user: { name: id.toUpperCase() } })));

test('create: mention => MENTION; assignee + reporter => COMMENT; author never notified', async () => {
  members('bob', 'author');
  const c = await service.create(ORG, AUTHOR, 'i1', 'hey @[bob] and @[author]');
  expect(c.mentions).toEqual(['bob', 'author']);
  expect(types()).toEqual(['assignee:COMMENT', 'bob:MENTION', 'reporter:COMMENT']);
  expect(notifications.notify).toHaveBeenCalledWith('bob', 'MENTION',
    expect.objectContaining({ issueId: 'i1', commentId: 'c1', title: 'Bug', byName: 'Author' }),
    { organizationId: 'o1', dedupeKey: 'MENTION:c1' });
  expect(activity.record).toHaveBeenCalledTimes(1);
  expect(emitToOrg).not.toHaveBeenCalled(); // realtime goes through the outbox now
});

test('create: a mentioned assignee gets ONE notification (MENTION), not MENTION + COMMENT', async () => {
  members('assignee');
  await service.create(ORG, AUTHOR, 'i1', 'ping @[assignee]');
  expect(types()).toEqual(['assignee:MENTION', 'reporter:COMMENT']);
});

test('create: assignee who is also reporter is notified once', async () => {
  repo.issueInOrg.mockResolvedValue({ ...ISSUE, reporterId: 'assignee' });
  await service.create(ORG, AUTHOR, 'i1', 'plain');
  expect(types()).toEqual(['assignee:COMMENT']);
});

test('create: author commenting on their own assigned issue notifies only the other party', async () => {
  repo.issueInOrg.mockResolvedValue({ ...ISSUE, assigneeId: 'author' });
  await service.create(ORG, AUTHOR, 'i1', 'plain');
  expect(types()).toEqual(['reporter:COMMENT']);
});

test('create: mentioning someone outside the org is rejected BEFORE anything is written', async () => {
  members('bob'); // "mallory" belongs to another tenant
  await expect(service.create(ORG, AUTHOR, 'i1', '@[bob] @[mallory]')).rejects.toMatchObject({
    status: 400, details: { invalidMentionIds: ['mallory'] },
  });
  expect(repo.createWithOutbox).not.toHaveBeenCalled();
  expect(notifications.notify).not.toHaveBeenCalled();
  expect(repo.membersByIds).toHaveBeenCalledWith('o1', ['bob', 'mallory']); // membership checked against THIS org
});

test('create: more than 20 distinct mentions is rejected', async () => {
  const body = Array.from({ length: 21 }, (_, i) => `@[u${i}]`).join(' ');
  await expect(service.create(ORG, AUTHOR, 'i1', body)).rejects.toMatchObject({ status: 400 });
  expect(repo.createWithOutbox).not.toHaveBeenCalled();
});

test('create: notification failure does not fail the comment', async () => {
  notifications.notify.mockRejectedValue(new Error('boom'));
  members('bob');
  const c = await service.create(ORG, AUTHOR, 'i1', 'hi @[bob]');
  expect(c.id).toBe('c1');
});

test('create: persists the comment event via the outbox (same call as the comment) and never emits directly', async () => {
  repo.createWithOutbox.mockImplementation(async (d, toEvent) => {
    const comment = { id: 'c1', ...d, createdAt: new Date('2026-01-02T03:04:05.000Z'), author: { id: 'author', name: 'Author' } };
    const ev = toEvent(comment);
    expect(ev).toEqual({
      type: 'comment:created',
      payload: { organizationId: 'o1', issueId: 'i1', comment: { ...comment, createdAt: '2026-01-02T03:04:05.000Z' } }, // JSON-safe
    });
    return comment;
  });
  const c = await service.create(ORG, AUTHOR, 'i1', 'plain');
  expect(repo.createWithOutbox).toHaveBeenCalledTimes(1);
  expect(repo.createWithOutbox).toHaveBeenCalledWith({ issueId: 'i1', authorId: 'author', body: 'plain' }, expect.any(Function));
  expect(emitToOrg).not.toHaveBeenCalled();
  expect(c.id).toBe('c1');
  expect(c.mentions).toEqual([]); // response shape unchanged: comment + mentions
});

test('create: if the comment/outbox transaction fails, the request fails and nothing is notified or recorded', async () => {
  repo.createWithOutbox.mockRejectedValue(new Error('tx rolled back'));
  await expect(service.create(ORG, AUTHOR, 'i1', 'hi')).rejects.toMatchObject({ message: 'tx rolled back' });
  expect(notifications.notify).not.toHaveBeenCalled();
  expect(activity.record).not.toHaveBeenCalled();
});

test('update: only the author may edit', async () => {
  repo.find.mockResolvedValue({ id: 'c1', authorId: 'someone', body: 'x' });
  await expect(service.update(AUTHOR, 'o1', 'i1', 'c1', 'y')).rejects.toMatchObject({ status: 403 });
  expect(repo.update).not.toHaveBeenCalled();
  repo.find.mockResolvedValue(null);
  await expect(service.update(AUTHOR, 'o1', 'i1', 'nope', 'y')).rejects.toMatchObject({ status: 404 });
});

test('update: only NEWLY added mentions are validated and notified', async () => {
  repo.find.mockResolvedValue({ id: 'c1', authorId: 'author', body: 'hi @[old]' });
  repo.update.mockImplementation(async (id, body) => ({ id, body, author: { id: 'author', name: 'Author' } }));
  members('newbie');
  const r = await service.update(AUTHOR, 'o1', 'i1', 'c1', 'hi @[old] @[newbie]');
  expect(repo.membersByIds).toHaveBeenCalledWith('o1', ['newbie']);
  expect(types()).toEqual(['newbie:MENTION']);
  expect(r.mentions).toEqual(['old', 'newbie']);
});

test('update: editing a comment that mentions someone who has since left the org still works', async () => {
  repo.find.mockResolvedValue({ id: 'c1', authorId: 'author', body: 'hi @[gone]' });
  repo.update.mockImplementation(async (id, body) => ({ id, body, author: { id: 'author', name: 'A' } }));
  await service.update(AUTHOR, 'o1', 'i1', 'c1', 'hi @[gone] edited');
  expect(repo.membersByIds).not.toHaveBeenCalled();
  expect(notifications.notify).not.toHaveBeenCalled();
});

test('update: newly mentioning a non-member is rejected and nothing is written', async () => {
  repo.find.mockResolvedValue({ id: 'c1', authorId: 'author', body: 'hi' });
  members();
  await expect(service.update(AUTHOR, 'o1', 'i1', 'c1', 'hi @[mallory]')).rejects.toMatchObject({ status: 400 });
  expect(repo.update).not.toHaveBeenCalled();
});

test('remove: author or ADMIN+ only', async () => {
  repo.find.mockResolvedValue({ id: 'c1', authorId: 'someone' });
  await expect(service.remove(AUTHOR, 'MEMBER', 'o1', 'i1', 'c1')).rejects.toMatchObject({ status: 403 });
  expect(repo.remove).not.toHaveBeenCalled();
  await service.remove(AUTHOR, 'ADMIN', 'o1', 'i1', 'c1');
  expect(repo.remove).toHaveBeenCalledWith('c1');
  repo.remove.mockReset();
  repo.find.mockResolvedValue({ id: 'c2', authorId: 'author' });
  await service.remove(AUTHOR, 'MEMBER', 'o1', 'i1', 'c2');
  expect(repo.remove).toHaveBeenCalledWith('c2');
});

test('remove: comment must belong to the issue', async () => {
  repo.find.mockResolvedValue(null);
  await expect(service.remove(AUTHOR, 'OWNER', 'o1', 'i1', 'c-from-other-issue')).rejects.toMatchObject({ status: 404 });
  expect(repo.find).toHaveBeenCalledWith('i1', 'c-from-other-issue');
});
