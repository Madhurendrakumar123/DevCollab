const prisma = require('../../infrastructure/database/prisma');
// Explicit selects: passwordHash and other secrets can never leak through these.
const PUBLIC = { id: true, email: true, name: true, avatarUrl: true, emailVerified: true, createdAt: true };
module.exports = {
  findById: (id) => prisma.user.findUnique({ where: { id }, select: PUBLIC }),
  update: (id, data) => prisma.user.update({ where: { id }, data, select: PUBLIC }),
  organizations: (userId) => prisma.membership.findMany({ where: { userId }, include: { organization: true } }),
};
