const prisma = require('../../infrastructure/database/prisma');
const include = {
  assignee: { select: { id: true, name: true, avatarUrl: true } },
  reporter: { select: { id: true, name: true } },
  labels: { include: { label: true } },
  _count: { select: { comments: true, pullRequests: true } },
};
const detailInclude = {
  ...include,
  pullRequests: { orderBy: { createdAt: 'desc' }, include: { repository: { select: { fullName: true } } } },
  project: { select: { id: true, key: true, name: true, status: true } },
};
// Every function takes an optional `db` (the root client or a transaction client), like activity.repository.
module.exports = {
  include,
  transaction: (fn, options = { timeout: 15000 }) => prisma.$transaction(fn, options),
  list: (where, orderBy, { skip, take }, db = prisma) => db.issue.findMany({ where, include, orderBy, skip, take }),
  count: (where, db = prisma) => db.issue.count({ where }),
  findInOrg: (organizationId, id, db = prisma) => db.issue.findFirst({ where: { id, organizationId }, include: detailInclude }),
  membership: (organizationId, userId, db = prisma) => db.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }),
  assigneeIsMember: (organizationId, userId, db = prisma) => db.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }),
  validLabelCount: (organizationId, ids, db = prisma) => db.label.count({ where: { organizationId, id: { in: ids } } }),

  // Atomic per-project numbering (DEV-1, DEV-2...): the counter UPDATE row-locks the project, so concurrent creates serialise.
  // Must run inside a transaction so a failed insert does not burn a number.
  create: async (organizationId, projectId, reporterId, { labelIds, ...data }, db = prisma) => {
    const p = await db.project.update({ where: { id: projectId, organizationId }, data: { issueCounter: { increment: 1 } } }); // P2025 -> 404 if not in this org
    const status = data.status || 'TODO';
    const last = await db.issue.aggregate({ where: { projectId, status }, _max: { position: true } });
    const issue = await db.issue.create({
      data: {
        ...data, status, organizationId, projectId, reporterId, number: p.issueCounter,
        position: (last._max.position ?? 0) + 1,
        completedAt: status === 'DONE' ? new Date() : null,
        ...(labelIds?.length && { labels: { create: labelIds.map((labelId) => ({ labelId })) } }),
      },
      include,
    });
    return { issue, projectKey: p.key };
  },

  // Scoped by organization as well as id (defence in depth; the caller has already loaded the issue in this org).
  update: (organizationId, id, { labelIds, ...data }, db = prisma) => db.issue.update({
    where: { id, organizationId },
    data: { ...data, ...(labelIds && { labels: { deleteMany: {}, create: labelIds.map((labelId) => ({ labelId })) } }) },
    include,
  }),
  remove: (organizationId, id, db = prisma) => db.issue.deleteMany({ where: { id, organizationId } }),

  // ---- kanban ordering ----
  maxPosition: async (projectId, status, excludeId, db = prisma) => {
    const r = await db.issue.aggregate({ where: { projectId, status, ...(excludeId && { id: { not: excludeId } }) }, _max: { position: true } });
    return r._max.position;
  },
  positionsNear: async (projectId, status, excludeId, position, gap, db = prisma) => {
    const rows = await db.issue.findMany({ where: { projectId, status, id: { not: excludeId }, position: { gte: position - gap, lte: position + gap } }, select: { position: true } });
    return rows.map((r) => r.position);
  },
  columnCards: (projectId, status, db = prisma) => db.issue.findMany({ where: { projectId, status }, select: { id: true, position: true }, orderBy: [{ position: 'asc' }, { id: 'asc' }] }),
  setPosition: (id, position, db = prisma) => db.issue.update({ where: { id }, data: { position }, select: { id: true } }),
};
