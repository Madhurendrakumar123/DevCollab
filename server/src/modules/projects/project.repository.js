
const prisma = require('../../infrastructure/database/prisma');

const counts = { _count: { select: { issues: true, members: true } } };
const memberInclude = {
  membership: {
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  },
};

// Every query is scoped by organizationId (directly or through the project)
// so a foreign id can never match.
module.exports = {
  list: (where, orderBy, { skip, take } = {}) =>
    prisma.project.findMany({
      where,
      orderBy,
      include: counts,
      skip,
      take,
    }),

  count: (where) => prisma.project.count({ where }),

  find: (organizationId, id) =>
    prisma.project.findFirst({
      where: { id, organizationId },
      include: counts,
    }),

  doneCounts: (organizationId, projectIds) =>
    prisma.issue.groupBy({
      by: ['projectId'],
      where: {
        organizationId,
        projectId: { in: projectIds },
        status: 'DONE',
      },
      _count: true,
    }),

  statusCounts: (organizationId, projectId) =>
    prisma.issue.groupBy({
      by: ['status'],
      where: { organizationId, projectId },
      _count: true,
    }),

  create: (data) => prisma.project.create({ data }),

  update: (organizationId, id, data) =>
    prisma.project.update({
      where: { id, organizationId },
      data,
    }),

  remove: (organizationId, id) =>
    prisma.project.delete({
      where: { id, organizationId },
    }),

  members: (organizationId, projectId) =>
    prisma.projectMember.findMany({
      where: {
        projectId,
        project: { organizationId },
      },
      include: memberInclude,
    }),

  findMembership: (organizationId, id) =>
    prisma.membership.findFirst({
      where: { id, organizationId },
    }),

  // organizationId is mandatory because ProjectMember has composite
  // foreign keys to both Project and Membership.
  addMember: (organizationId, projectId, membershipId) =>
    prisma.projectMember.create({
      data: {
        organizationId,
        projectId,
        membershipId,
      },
      include: memberInclude,
    }),

  removeMember: (organizationId, projectId, membershipId) =>
    prisma.projectMember.deleteMany({
      where: {
        projectId,
        membershipId,
        project: { organizationId },
      },
    }),
};
