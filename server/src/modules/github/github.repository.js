const prisma = require('../../infrastructure/database/prisma');
module.exports = {
  listRepos: (organizationId) => prisma.repository.findMany({
    where: { organizationId }, orderBy: { fullName: 'asc' },
    include: { _count: { select: { pullRequests: true } }, project: { select: { id: true, key: true, name: true } } },
  }),
  findRepo: (organizationId, id) => prisma.repository.findFirst({ where: { id, organizationId } }),
  updateRepo: (id, data) => prisma.repository.update({ where: { id }, data, include: { _count: { select: { pullRequests: true } }, project: { select: { id: true, key: true, name: true } } } }),
  findProject: (organizationId, id) => prisma.project.findFirst({ where: { id, organizationId } }),
  listInstallations: (organizationId) => prisma.githubInstallation.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } }),
  findInstallationByGithubId: (installationId) => prisma.githubInstallation.findUnique({ where: { installationId } }),
  findInstallationInOrg: (organizationId, id) => prisma.githubInstallation.findFirst({ where: { id, organizationId } }),
  upsertInstallation: ({ organizationId, installationId, accountLogin, accountType, installedById }) => prisma.githubInstallation.upsert({
    where: { installationId }, update: { accountLogin, accountType }, create: { organizationId, installationId, accountLogin, accountType, installedById },
  }),
  deleteInstallationAndRepos: (organizationId, installation) => prisma.$transaction([
    prisma.repository.deleteMany({ where: { organizationId, installationId: installation.installationId } }),
    prisma.githubInstallation.delete({ where: { id: installation.id } }),
  ]),
  membership: (userId, organizationId) => prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }),
};
