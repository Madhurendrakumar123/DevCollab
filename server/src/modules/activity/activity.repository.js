const prisma = require('../../infrastructure/database/prisma');
module.exports = {
  create: (data, db = prisma) => db.activity.create({ data }),
  // Always scoped by organization: an entityId from another tenant simply matches nothing.
  list: (organizationId, { entityType, entityId, actorId, action, skip, take }) => prisma.activity.findMany({
    where: { organizationId, ...(entityType && { entityType }), ...(entityId && { entityId }), ...(actorId && { actorId }), ...(action && { action }) },
    include: { actor: { select: { id: true, name: true, avatarUrl: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take,
  }),
};
