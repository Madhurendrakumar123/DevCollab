const prisma = require('../../infrastructure/database/prisma');
const userSelect = { id: true, name: true, email: true, avatarUrl: true };
const withUser = { user: { select: userSelect } };
const db = (tx) => tx || prisma;

// Every read/write is scoped by organizationId; `tx` is an optional transaction client.
module.exports = {
  // Serialises every membership-changing operation of ONE organization (row lock on the Organization row).
  // Without it, two concurrent "demote/remove the other owner" requests could both pass the
  // "at least one owner" check and leave the organization ownerless.
  withOrgLock: (organizationId, fn) => prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`;
    return fn(tx);
  }),
  list: (organizationId) => prisma.membership.findMany({ where: { organizationId }, include: withUser, orderBy: { createdAt: 'asc' } }),
  find: (organizationId, id, tx) => db(tx).membership.findFirst({ where: { id, organizationId }, include: withUser }),
  findByUser: (organizationId, userId, tx) => db(tx).membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }),
  updateRole: async (organizationId, id, role, tx) => {
    const r = await db(tx).membership.updateMany({ where: { id, organizationId }, data: { role } });
    return r.count ? db(tx).membership.findFirst({ where: { id, organizationId }, include: withUser }) : null;
  },
  remove: async (organizationId, id, tx) => (await db(tx).membership.deleteMany({ where: { id, organizationId } })).count,
  countOwners: (organizationId, tx) => db(tx).membership.count({ where: { organizationId, role: 'OWNER' } }),
  add: (organizationId, userId, role, tx) => db(tx).membership.create({ data: { organizationId, userId, role } }),
};
