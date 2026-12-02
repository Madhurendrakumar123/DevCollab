const prisma = require('../../infrastructure/database/prisma');
module.exports = {
  slugExists: async (slug) => !!(await prisma.organization.findUnique({ where: { slug } })),
  create: (name, slug, userId) => prisma.organization.create({
    data: { name, slug, memberships: { create: { userId, role: 'OWNER' } } },
  }),
  update: (id, data) => prisma.organization.update({ where: { id }, data }),
  remove: (id) => prisma.organization.delete({ where: { id } }),
};
