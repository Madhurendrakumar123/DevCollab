const prisma = require('../../infrastructure/database/prisma');
module.exports = {
  forIssue: (issueId) => prisma.pullRequest.findMany({ where: { issueId } }),
  listForOrg: (organizationId, { state, skip, take }) => {
    const where = { repository: { organizationId }, ...(state && { state }) };
    return Promise.all([
      prisma.pullRequest.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip, take,
        include: {
          repository: { select: { fullName: true } },
          issue: { select: { id: true, number: true, title: true, project: { select: { key: true } } } },
        },
      }),
      prisma.pullRequest.count({ where }),
    ]);
  },
};
