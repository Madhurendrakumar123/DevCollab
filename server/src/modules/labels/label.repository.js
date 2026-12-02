const prisma = require('../../infrastructure/database/prisma');
const usage = { _count: { select: { issues: true } } };
// Every query is scoped by organizationId so a label id from another organization never matches.
module.exports = {
  list: (where, { skip, take } = {}, withCounts = false) => prisma.label.findMany({
    where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip, take, ...(withCounts && { include: usage }),
  }),
  count: (where) => prisma.label.count({ where }),
  find: (organizationId, id) => prisma.label.findFirst({ where: { id, organizationId }, include: usage }),
  findByName: (organizationId, name, excludeId) => prisma.label.findFirst({
    where: { organizationId, name: { equals: name, mode: 'insensitive' }, ...(excludeId && { id: { not: excludeId } }) },
  }),
  countInOrg: (organizationId, ids) => prisma.label.count({ where: { organizationId, id: { in: ids } } }),
  create: (data) => prisma.label.create({ data }),
  update: (organizationId, id, data) => prisma.label.update({ where: { id, organizationId }, data }),
  remove: (organizationId, id) => prisma.label.deleteMany({ where: { id, organizationId } }),
};
