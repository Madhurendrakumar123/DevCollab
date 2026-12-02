const prisma = require('../../infrastructure/database/prisma');
const author = { select: { id: true, name: true, avatarUrl: true } };
module.exports = {
  issueInOrg: (organizationId, id) => prisma.issue.findFirst({ where: { id, organizationId }, select: { id: true, assigneeId: true, reporterId: true, title: true, number: true, project: { select: { key: true } } } }),
  list: (issueId, { skip, take } = {}) => prisma.comment.findMany({ where: { issueId }, include: { author }, orderBy: { createdAt: 'asc' }, ...(skip !== undefined && { skip }), take: take ?? 1000 }),
  create: (data) => prisma.comment.create({ data, include: { author } }),
  // Comment + its outbox event in ONE transaction: the event exists if and only if the comment was committed.
  // `toEvent(comment)` returns { type, payload } for the OutboxEvent row (see comment.service.js).
  createWithOutbox: (data, toEvent) => prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({ data, include: { author } });
    await tx.outboxEvent.create({ data: toEvent(comment) });
    return comment;
  }),
  find: (issueId, id) => prisma.comment.findFirst({ where: { id, issueId } }),
  update: (id, body) => prisma.comment.update({ where: { id }, data: { body }, include: { author } }),
  remove: (id) => prisma.comment.delete({ where: { id } }),
  // Only users who are members of THIS organization can be mentioned.
  membersByIds: (organizationId, userIds) => prisma.membership.findMany({ where: { organizationId, userId: { in: userIds } }, select: { userId: true, user: { select: { name: true } } } }),
};
