const prisma = require('../../infrastructure/database/prisma');
const { defaultsFor } = require('./notification.types');

// Tenant isolation for reads: a user only sees notifications of orgs they still belong to (plus org-less ones).
async function visibleWhere(userId, extra = {}) {
  const ms = await prisma.membership.findMany({ where: { userId }, select: { organizationId: true } });
  return { userId, OR: [{ organizationId: null }, { organizationId: { in: ms.map((m) => m.organizationId) } }], ...extra };
}

module.exports = {
  // Every helper used by notify() takes an optional trailing Prisma client (`db`), so it can run inside a caller's
  // $transaction (same convention as activity.repository.js). Defaults to the shared client.
  create: (data, db = prisma) => db.notification.create({ data }),
  // Duplicate-safe insert for transactions: ON CONFLICT DO NOTHING never aborts the surrounding Postgres transaction
  // (a caught unique-violation would). Returns the new row, or null if (userId, dedupeKey) already existed.
  async createIfAbsent(data, db = prisma) {
    const { count } = await db.notification.createMany({ data: [data], skipDuplicates: true });
    return count ? db.notification.findUnique({ where: { userId_dedupeKey: { userId: data.userId, dedupeKey: data.dedupeKey } } }) : null;
  },
  async list(userId, { skip, take, unread }) {
    const where = await visibleWhere(userId, unread ? { readAt: null } : {});
    const [items, total] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.notification.count({ where }),
    ]);
    return { items, total };
  },
  async unreadCount(userId) { return prisma.notification.count({ where: await visibleWhere(userId, { readAt: null }) }); },
  // All mutations are scoped by userId: another user's id simply matches 0 rows.
  markRead: (userId, id) => prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } }),
  markUnread: (userId, id) => prisma.notification.updateMany({ where: { id, userId, readAt: { not: null } }, data: { readAt: null } }),
  markAllRead: (userId) => prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } }),
  exists: (userId, id) => prisma.notification.count({ where: { id, userId } }),
  remove: (userId, id) => prisma.notification.deleteMany({ where: { id, userId } }),

  // preferences
  listPreferences: (userId) => prisma.notificationPreference.findMany({ where: { userId } }),
  getPreference: (userId, type, db = prisma) => db.notificationPreference.findUnique({ where: { userId_type: { userId, type } } }),
  upsertPreferences: (userId, items) => prisma.$transaction(items.map(({ type, ...flags }) => prisma.notificationPreference.upsert({
    where: { userId_type: { userId, type } }, update: flags,
    // First-time rows: flags the caller did not supply get the type's defaults (not the column defaults), explicit values win.
    create: { userId, type, ...defaultsFor(type), ...flags },
  }))),

  // lookups used when creating / emailing a notification
  issueContext: (id, db = prisma) => db.issue.findUnique({ where: { id }, select: { id: true, organizationId: true, title: true, number: true, project: { select: { key: true } } } }),
  isMember: async (organizationId, userId, db = prisma) => !!(await db.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } }, select: { id: true } })),
  recipient: (userId) => prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, emailVerified: true } }),
};
